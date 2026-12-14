import { enforceRateLimit } from '../lib/rate-limit.js';
import { isKpRequest, KP_TRIAL_EXPIRED_TEXT } from '../lib/kp-request.js';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { USER_BLOCKED_ERROR, userIsBlocked } from '../lib/account-block.js';
import { buildInviteEmail, joinedMessage, sendInviteEmail } from '../lib/invite-mail.js';
import { sendTelegram, statusKeyboard } from '../lib/signup-notify.js';
import { APPROVAL_MODES, cleanCancelReason, cleanRejectReason, normalizeApprovalMode, planDelete, planTransition, planUpdate } from '../lib/approvals.js';
import { recalculateRequest } from './calculate.js';
import { requestOrigin } from '../lib/request-origin.js';
import { HttpError } from '../lib/http-error.js';
import { localizeError, normLang, requestLang, serverT } from '../lib/i18n-server.js';
import { isOrgReadOnly, loadOrgContract } from '../lib/billing/access.js';

// Logist seats only. The owner is a fourth person and does not consume one.
const MAX_TEAM_SEATS = 3;
const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const TEAM_ROLES = new Set(['owner', 'logist']);
// Права логіста (колонки org_member_permissions.can_*). Рядка немає = значення за замовчуванням: усе, крім підпису.
// Право перевіряє БАЗА (member_can у тригерах і RPC); тут лише керування ними і показ у «Команді».
// accept = «Приймати заявки в роботу»: діє лише в режимі company_settings.approval_mode = 'logist_can_accept'.
export const MEMBER_PERMISSIONS = ['acts', 'sign', 'fleet', 'clients', 'contracts', 'accept'];
export const DEFAULT_MEMBER_PERMISSIONS = { acts: true, sign: false, fleet: true, clients: true, contracts: true, accept: false };
const ALL_PERMISSIONS = { acts: true, sign: true, fleet: true, clients: true, contracts: true, accept: true };
const NOTIFICATIONS_LIMIT = 100;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const INVITE_ROLES = new Set(['logist']);
// «Команда» shows invites from the last 30 days, newest first.
const INVITE_HISTORY_MS = 30 * 24 * 60 * 60 * 1000;
const INVITE_HISTORY_LIMIT = 20;
const INVITE_COLUMNS = 'id, org_id, email, org_role, expires_at, accepted_at, revoked_at, declined_at, created_at, invited_by';

export { HttpError };

export function tokenHash(token) {
    return createHash('sha256').update(String(token)).digest('hex');
}

function inviteSigningPayload(invite) {
    return [
        invite.id,
        String(invite.email || '').trim().toLowerCase(),
        invite.org_role,
        invite.expires_at
    ].join('|');
}

function inviteSigningSecret(secret) {
    const value = secret === undefined ? process.env.INVITE_SIGNING_SECRET : secret;
    if (!value) {
        throw new HttpError(500, 'INVITE_SECRET_MISSING', 'Не налаштовано INVITE_SIGNING_SECRET.', { key: 'srv.err.team.invite_secret_missing' });
    }
    return String(value);
}

export function inviteSignature(invite, secret) {
    return createHmac('sha256', inviteSigningSecret(secret))
        .update(inviteSigningPayload(invite))
        .digest('base64url');
}

export function signedInviteToken(invite, secret) {
    return `v2.${invite.id}.${inviteSignature(invite, secret)}`;
}

export function signedInviteTokenIsValid(token, invite, secret) {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || parts[0] !== 'v2' || parts[1] !== invite.id) return false;
    const actual = Buffer.from(parts[2]);
    const expected = Buffer.from(inviteSignature(invite, secret));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
}

const CALC_JSON_MAX = 200 * 1024;
const CALC_VEHICLES_MAX = 20;
const CALC_SNAPSHOT_MAX = 8 * 1024;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Invite id from a signed v2 link, or null. The signature is checked against the row later.
export function signedInviteId(token) {
    const text = String(token || '');
    if (text.length < 32 || text.length > 512) return null;
    const parts = text.split('.');
    if (parts.length !== 3 || parts[0] !== 'v2' || !UUID_RE.test(parts[1]) || !parts[2]) return null;
    return parts[1].toLowerCase();
}

// sent / accepted / declined / expired / revoked.
export function inviteStatus(invite, now = Date.now()) {
    if (!invite) return 'revoked';
    if (invite.accepted_at) return 'accepted';
    if (invite.revoked_at) return 'revoked';
    if (invite.declined_at) return 'declined';
    if (!(Date.parse(invite.expires_at) > now)) return 'expired';
    return 'sent';
}

export function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(value || '').trim());
}

export function siteUrl(req) {
    const configured = String(process.env.SITE_URL || 'https://trip-control.com').trim();
    let fallback = 'https://trip-control.com';
    try {
        fallback = new URL(configured).origin;
    } catch { /* default */ }
    return req ? requestOrigin(req, fallback) : fallback;
}

// Origin береться з запиту (Origin / x-forwarded-host / Host) через allowlist. У GET-списку «Команди» немає заголовка Origin,
// тож за проксі app → сайт домен береться з x-forwarded-host, інакше це домен сайту (SITE_URL / trip-control.com).
export function inviteUrl(invite, req) {
    return `${siteUrl(req)}/?team_invite=${encodeURIComponent(signedInviteToken(invite))}`;
}

export function canInviteRole(actorRole, invitedRole) {
    return actorRole === 'owner' && INVITE_ROLES.has(invitedRole);
}

// True when turning someone into an active logist would pass the seat cap.
// Already-active logists do not consume a second seat.
export function activationExceedsLogistCap({ activeLogists, pendingInvites, wasActiveLogist }) {
    if (wasActiveLogist) return false;
    const active = Number(activeLogists) || 0;
    const pending = Number(pendingInvites) || 0;
    return active + pending >= MAX_TEAM_SEATS;
}

// Invite creates and resends share one bucket: 10 audited actions per org per hour.
export const INVITE_RATE_LIMIT = 10;
const INVITE_RATE_WINDOW_MS = 60 * 60 * 1000;

export function inviteActionRateLimited(recentActions, limit = INVITE_RATE_LIMIT) {
    return (Number(recentActions) || 0) >= limit;
}

export function secondActiveOwnerBlocked(otherActiveOwners) {
    return (Number(otherActiveOwners) || 0) >= 1;
}

function profileWriteError(error, ownerMessage, ownerKey) {
    const mapped = inviteRpcHttpError(error && error.message);
    if (mapped) return mapped;
    if (String(error && error.message || '').includes('LAST_ACTIVE_OWNER')) {
        return new HttpError(409, 'LAST_ACTIVE_OWNER', ownerMessage, { key: ownerKey });
    }
    if (String(error && error.message || '').includes('SECOND_ACTIVE_OWNER')) {
        return new HttpError(409, 'SECOND_ACTIVE_OWNER', 'У компанії вже є активний власник.', { key: 'srv.err.team.second_active_owner' });
    }
    return null;
}

export function canManageMember(actorRole, targetRole) {
    return actorRole === 'owner' && TEAM_ROLES.has(targetRole);
}

export const OLD_ORG_HAS_DATA_MESSAGE = 'У вашому акаунті вже є дані: розрахунки, автопарк, налаштування або інші учасники. ' + // i18n-keep: константа тексту; ключ srv.err.team.old_org_has_data передається в HttpError у місцях використання
    'Щоб їх не втратити, приєднатися цим акаунтом не можна. Попросіть власника надіслати запрошення на інший email.'; // i18n-keep: константа тексту; ключ srv.err.team.old_org_has_data передається в HttpError у місцях використання

export function inviteRpcHttpError(message) {
    const text = String(message || '');
    if (text.includes('INVITE_NOT_ACTIVE')) {
        return new HttpError(404, 'INVITE_NOT_ACTIVE', 'Запрошення не знайдено або воно вже використане.', { key: 'srv.err.team.invite_not_active' });
    }
    if (text.includes('INVITE_DECLINED')) {
        return new HttpError(409, 'INVITE_DECLINED', 'Запрошення відхилено. Попросіть власника надіслати нове.', { key: 'srv.err.team.invite_declined' });
    }
    if (text.includes('INVITE_EXPIRED')) {
        return new HttpError(410, 'INVITE_EXPIRED', 'Термін дії запрошення минув.', { key: 'srv.err.team.invite_expired' });
    }
    if (text.includes('INVITE_EMAIL_MISMATCH')) {
        return new HttpError(403, 'INVITE_EMAIL_MISMATCH', 'Запрошення призначене для іншого email.', { key: 'srv.err.team.invite_email_mismatch' });
    }
    if (text.includes('INVITE_ORG_BLOCKED')) {
        return new HttpError(403, 'INVITE_ORG_BLOCKED', 'Компанія недоступна.', { key: 'srv.err.team.invite_org_blocked' });
    }
    if (text.includes('OLD_ORG_HAS_DATA')) {
        return new HttpError(409, 'OLD_ORG_HAS_DATA', OLD_ORG_HAS_DATA_MESSAGE, { key: 'srv.err.team.old_org_has_data' });
    }
    if (text.includes('ACCOUNT_ALREADY_IN_ORG')) {
        return new HttpError(409, 'ACCOUNT_ALREADY_IN_ORG', OLD_ORG_HAS_DATA_MESSAGE, { key: 'srv.err.team.old_org_has_data' });
    }
    if (text.includes('MEMBER_LIMIT')) {
        return new HttpError(409, 'MEMBER_LIMIT', `Можна мати лише ${MAX_TEAM_SEATS} логістів, включно з активними запрошеннями.`, { key: 'srv.err.team.member_limit', params: { max_team_seats: MAX_TEAM_SEATS } });
    }
    return null;
}

const STATUS_ERRORS = {
    accepted: () => new HttpError(404, 'INVITE_NOT_ACTIVE', 'Запрошення вже прийнято.', { key: 'srv.err.team.invite_already_accepted' }),
    revoked: () => new HttpError(404, 'INVITE_NOT_ACTIVE', 'Запрошення скасовано власником.', { key: 'srv.err.team.invite_revoked' }),
    declined: () => new HttpError(409, 'INVITE_DECLINED', 'Запрошення відхилено. Попросіть власника надіслати нове.', { key: 'srv.err.team.invite_declined' }),
    expired: () => new HttpError(410, 'INVITE_EXPIRED', 'Термін дії запрошення минув. Попросіть власника надіслати нове.', { key: 'srv.err.team.invite_expired_ask_new' })
};

const BAD_LINK = () => new HttpError(400, 'BAD_INVITE_TOKEN', 'Посилання запрошення недійсне або застаріле. Попросіть власника надіслати нове.', { key: 'srv.err.team.bad_invite_token' });

// Everything that touches Supabase, mail or Telegram. deps: { supabase, fetch, env }.
export function createTeamService(deps) {
    const supabase = deps.supabase;
    const env = deps.env || {};
    const now = () => (typeof deps.now === 'function' ? deps.now() : Date.now());

    async function requireUser(req, options = {}) {
        const authHeader = req.headers && req.headers.authorization;
        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            throw new HttpError(401, 'AUTH_REQUIRED', 'Необхідна авторизація.', { key: 'srv.err.auth.required' }); // srv.err.auth.required
        }

        const token = authHeader.slice('Bearer '.length);
        const { data: { user }, error: authError } = await supabase.auth.getUser(token);
        if (authError || !user) {
            throw new HttpError(401, 'BAD_TOKEN', 'Недійсний токен.', { key: 'srv.err.auth.bad_token' }); // srv.err.auth.bad_token
        }
        if (userIsBlocked(user)) {
            throw new HttpError(403, USER_BLOCKED_ERROR.code, USER_BLOCKED_ERROR.error, { key: 'srv.err.auth.user_blocked' });
        }

        const { data: profile, error: profileError } = await supabase
            .from('profiles')
            .select('id, email, org_id, org_role, member_status, organizations(id, name, status, work_mode, plan)')
            .eq('id', user.id)
            .single();

        if (profileError || !profile || !profile.org_id) {
            throw new HttpError(403, 'NO_PROFILE', 'Профіль користувача не знайдено.', { key: 'srv.err.auth.no_profile' }); // srv.err.auth.no_profile
        }
        if (profile.member_status !== 'active' && options.allowDisabled !== true) {
            throw new HttpError(403, 'MEMBER_DISABLED', 'Доступ до компанії відключено.', { key: 'srv.err.auth.member_disabled' }); // srv.err.auth.member_disabled
        }
        if (!profile.organizations || profile.organizations.status === 'blocked') {
            throw new HttpError(403, 'ORG_BLOCKED', 'Доступ компанії заблоковано.', { key: 'srv.err.auth.org_blocked' }); // srv.err.auth.org_blocked
        }

        return { user, profile };
    }

    function requireOwner(actor) {
        if (actor.profile.org_role !== 'owner') {
            throw new HttpError(403, 'OWNER_ONLY', 'Ця дія доступна лише власнику.', { key: 'srv.err.team.owner_only' });
        }
    }

    async function audit(actorId, orgId, action, entity, entityId, detail = null) {
        const { error } = await supabase.from('security_audit_log').insert({
            actor: actorId,
            org_id: orgId,
            action,
            entity,
            entity_id: entityId || null,
            detail
        });
        if (error) console.warn('team audit failed:', error.message);
    }

    async function activeOwnerCount(orgId, excludeUserId = null) {
        let query = supabase
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('org_id', orgId)
            .eq('member_status', 'active')
            .eq('org_role', 'owner');
        if (excludeUserId) query = query.neq('id', excludeUserId);
        const { count, error } = await query;
        if (error) throw error;
        return count || 0;
    }

    async function assertInviteRate(orgId) {
        const since = new Date(now() - INVITE_RATE_WINDOW_MS).toISOString();
        const { count, error } = await supabase
            .from('security_audit_log')
            .select('id', { count: 'exact', head: true })
            .eq('org_id', orgId)
            .in('action', ['invite_member', 'resend_invite'])
            .gte('at', since);
        if (error) throw error;
        if (inviteActionRateLimited(count)) {
            throw new HttpError(429, 'INVITE_RATE_LIMIT', 'Забагато запрошень за останню годину. Спробуйте пізніше.', { key: 'srv.err.team.invite_rate_limit' });
        }
    }

    async function activeLogistCount(orgId, excludeUserId = null) {
        let query = supabase
            .from('profiles')
            .select('id', { count: 'exact', head: true })
            .eq('org_id', orgId)
            .eq('member_status', 'active')
            .eq('org_role', 'logist');
        if (excludeUserId) query = query.neq('id', excludeUserId);
        const { count, error } = await query;
        if (error) throw error;
        return count || 0;
    }

    // A pending invite holds a seat until it is accepted, declined, revoked or expires.
    async function pendingInviteCount(orgId, excludeInviteId = null) {
        let query = supabase
            .from('org_invites')
            .select('id', { count: 'exact', head: true })
            .eq('org_id', orgId)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .is('declined_at', null)
            .gt('expires_at', new Date(now()).toISOString());
        if (excludeInviteId) query = query.neq('id', excludeInviteId);
        const { count, error } = await query;
        if (error) throw error;
        return count || 0;
    }

    async function teamSeatUsage(orgId, excludeInviteId = null) {
        const [logists, pending] = await Promise.all([
            activeLogistCount(orgId),
            pendingInviteCount(orgId, excludeInviteId)
        ]);
        return { logists, pending, used: logists + pending, limit: MAX_TEAM_SEATS };
    }

    async function emailsById(ids) {
        const unique = Array.from(new Set((ids || []).filter(Boolean)));
        if (!unique.length) return new Map();
        const { data, error } = await supabase
            .from('profiles')
            .select('id, email')
            .in('id', unique);
        if (error) throw error;
        return new Map((data || []).map(row => [row.id, row.email || '']));
    }

    async function listTeam(actor) {
        const orgId = actor.profile.org_id;
        const [{ data: members, error: membersError }, usersResult, settingsResult, seats] = await Promise.all([
            supabase
                .from('profiles')
                .select('id, email, org_role, member_status, created_at')
                .eq('org_id', orgId)
                .order('created_at'),
            supabase.auth.admin.listUsers({ page: 1, perPage: 200 }),
            supabase
                .from('company_settings')
                .select('settings')
                .eq('org_id', orgId)
                .maybeSingle(),
            teamSeatUsage(orgId)
        ]);
        if (membersError) throw membersError;
        if (usersResult.error) throw usersResult.error;
        if (settingsResult.error) throw settingsResult.error;

        const authById = new Map(
            (usersResult.data?.users || []).map(user => [user.id, user])
        );
        const permissionRows = await loadPermissionRows(orgId);
        const result = (members || []).map(member => {
            const authUser = authById.get(member.id);
            const visible = actor.profile.org_role === 'owner' || member.id === actor.user.id;
            return {
                ...member,
                email: member.email || authUser?.email || '',
                last_sign_in_at: authUser?.last_sign_in_at || null,
                ...(visible ? { permissions: permissionsOf(member, permissionRows) } : {})
            };
        });

        let invites = [];
        if (actor.profile.org_role === 'owner') {
            const { data, error } = await supabase
                .from('org_invites')
                .select('id, email, org_role, expires_at, accepted_at, revoked_at, declined_at, created_at')
                .eq('org_id', orgId)
                .is('revoked_at', null)
                .gte('created_at', new Date(now() - INVITE_HISTORY_MS).toISOString())
                .order('created_at', { ascending: false })
                .limit(INVITE_HISTORY_LIMIT);
            if (error) throw error;
            invites = (data || []).map(invite => {
                const status = inviteStatus(invite, now());
                // Accepted invites keep their row for history but no longer need a link.
                return {
                    ...invite,
                    status,
                    invite_url: status === 'accepted' ? '' : inviteUrl(invite, actor.req)
                };
            });
        }

        const activeOwners = result.filter(member =>
            member.org_role === 'owner' && member.member_status === 'active'
        ).length;

        return {
            organization: {
                id: actor.profile.organizations.id,
                name: actor.profile.organizations.name,
                work_mode: actor.profile.organizations.work_mode || 'solo'
            },
            actor: {
                id: actor.user.id,
                org_role: actor.profile.org_role,
                member_status: actor.profile.member_status
            },
            logists_see_all: settingsResult.data?.settings?.logists_see_all === true,
            approval_mode: normalizeApprovalMode(settingsResult.data?.settings?.approval_mode),
            active_owner_count: activeOwners,
            seats,
            members: result,
            invites
        };
    }

    // Мова листа-запрошення. Контроль+ — мова одержувача (user_metadata.lang його акаунта, якщо він уже є), інакше uk.
    // Решта — мова запрошувача, як раніше.
    async function inviteLang(email, actor) {
        const org = actor.profile.organizations;
        if (!org || org.plan !== 'control_plus') return requestLang(actor.req, actor.user);
        try {
            const found = await supabase.from('profiles').select('id').eq('email', email).limit(1);
            const id = found.data && found.data[0] && found.data[0].id;
            if (!id) return 'uk';
            const { data } = await supabase.auth.admin.getUserById(id);
            return normLang(data && data.user && data.user.user_metadata && data.user.user_metadata.lang) || 'uk';
        } catch {
            return 'uk';
        }
    }

    // Own letter through Resend for every invite, new or existing account.
    // On failure the owner still has the link in «Команда».
    async function deliverInvite(invite, url, actor) {
        const message = buildInviteEmail({
            orgName: actor.profile.organizations.name,
            inviterEmail: actor.profile.email || actor.user.email || '',
            url,
            expiresAt: invite.expires_at,
            lang: await inviteLang(invite.email, actor)
        });
        try {
            await sendInviteEmail(invite.email, message, { fetch: deps.fetch, env, timeoutMs: deps.mailTimeoutMs });
            return 'email';
        } catch (error) {
            console.warn('invite mail failed:', error && error.code);
            return 'manual_link';
        }
    }

    async function inviteMember(actor, body) {
        requireOwner(actor);
        const orgId = actor.profile.org_id;
        const email = String(body.email || '').trim().toLowerCase();
        const role = String(body.org_role || 'logist');

        if (!validEmail(email)) {
            throw new HttpError(400, 'BAD_EMAIL', 'Вкажіть коректний email.', { key: 'srv.err.team.bad_email' });
        }
        if (!INVITE_ROLES.has(role)) {
            throw new HttpError(400, 'BAD_ROLE', 'Запросити можна лише логіста.', { key: 'srv.err.team.bad_role' });
        }
        if (!canInviteRole(actor.profile.org_role, role)) {
            throw new HttpError(403, 'OWNER_ONLY', 'Запрошення доступні лише власнику.', { key: 'srv.err.team.invite_owner_only' });
        }

        const { data: existingMember, error: existingMemberError } = await supabase
            .from('profiles')
            .select('id, member_status')
            .eq('org_id', orgId)
            .eq('email', email)
            .maybeSingle();
        if (existingMemberError) throw existingMemberError;
        if (existingMember?.member_status === 'active') {
            throw new HttpError(409, 'ALREADY_MEMBER', 'Цей користувач уже в команді.', { key: 'srv.err.team.already_member' });
        }

        const enablingTeam = (actor.profile.organizations.work_mode || 'solo') === 'solo';
        if (enablingTeam && body.enable_team !== true) {
            throw new HttpError(409, 'TEAM_MODE_REQUIRED', 'Спочатку підтвердьте командний режим.', { key: 'srv.err.team.team_mode_required' });
        }

        // A new invite to the same email replaces the old one (sent, expired or declined).
        const { data: pendingInvite, error: pendingError } = await supabase
            .from('org_invites')
            .select('id, org_role')
            .eq('org_id', orgId)
            .eq('email', email)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .maybeSingle();
        if (pendingError) throw pendingError;

        // Seats and rate first: a refused invite leaves the old one working.
        // The invite being replaced does not hold a second seat.
        const seats = await teamSeatUsage(orgId, pendingInvite ? pendingInvite.id : null);
        if (seats.used >= seats.limit) {
            throw new HttpError(409, 'MEMBER_LIMIT', `Уже зайнято ${seats.used} з ${seats.limit} логістів.`, { key: 'srv.err.team.seats_taken', params: { used: seats.used, limit: seats.limit } });
        }
        await assertInviteRate(orgId);

        if (pendingInvite) {
            const { error: revokeError } = await supabase
                .from('org_invites')
                .update({ revoked_at: new Date(now()).toISOString() })
                .eq('id', pendingInvite.id)
                .is('accepted_at', null)
                .is('revoked_at', null);
            if (revokeError) throw revokeError;
        }

        const rawToken = randomBytes(32).toString('base64url');
        const expiresAt = new Date(now() + INVITE_TTL_MS).toISOString();
        const { data: invite, error: inviteError } = await supabase
            .from('org_invites')
            .insert({
                org_id: orgId,
                email,
                org_role: role,
                token_hash: tokenHash(rawToken),
                invited_by: actor.user.id,
                expires_at: expiresAt
            })
            .select('id, email, org_role, expires_at')
            .single();
        if (inviteError) {
            const mapped = inviteRpcHttpError(inviteError.message);
            if (mapped) throw mapped;
            throw inviteError;
        }

        if (enablingTeam) {
            const { error: modeError } = await supabase
                .from('organizations')
                .update({ work_mode: 'team' })
                .eq('id', orgId);
            if (modeError) {
                await supabase.from('org_invites').delete().eq('id', invite.id);
                throw modeError;
            }
            await audit(actor.user.id, orgId, 'set_work_mode', 'organizations', orgId, {
                old: 'solo',
                new: 'team',
                reason: 'first_invite'
            });
            actor.profile.organizations.work_mode = 'team';
        }

        const url = inviteUrl(invite, actor.req);
        const delivery = await deliverInvite(invite, url, actor);

        await audit(actor.user.id, orgId, 'invite_member', 'org_invites', invite.id, {
            email,
            org_role: role,
            delivery
        });

        return {
            ok: true,
            invite_id: invite.id,
            expires_at: invite.expires_at,
            delivery,
            invite_url: url,
            work_mode: actor.profile.organizations.work_mode
        };
    }

    async function loadSignedInvite(token) {
        const id = signedInviteId(token);
        if (!id) throw BAD_LINK();
        const { data: invite, error } = await supabase
            .from('org_invites')
            .select(INVITE_COLUMNS + ', token_hash, organizations(name, status)')
            .eq('id', id)
            .maybeSingle();
        if (error) throw error;
        if (!invite || !signedInviteTokenIsValid(token, invite)) throw BAD_LINK();
        return invite;
    }

    // No login: what the invite screen needs before sign-in or sign-up.
    async function inviteInfo(body) {
        const invite = await loadSignedInvite(body.token);
        const org = invite.organizations || {};
        let status = inviteStatus(invite, now());
        if (status === 'sent' && org.status === 'blocked') status = 'unavailable';
        const [inviters, existing] = await Promise.all([
            emailsById([invite.invited_by]),
            supabase
                .from('profiles')
                .select('id')
                .eq('email', String(invite.email || '').toLowerCase())
                .limit(1)
        ]);
        if (existing.error) throw existing.error;
        return {
            invite_id: invite.id,
            email: invite.email,
            org_name: org.name || '',
            inviter_email: inviters.get(invite.invited_by) || '',
            status,
            expires_at: invite.expires_at,
            account_exists: (existing.data || []).length > 0
        };
    }

    // Active invites for the signed-in, confirmed email (self-registered before opening the link).
    async function myInvites(actor) {
        const email = String(actor.user.email || '').trim().toLowerCase();
        if (!email || !actor.user.email_confirmed_at) return { invites: [] };
        const { data, error } = await supabase
            .from('org_invites')
            .select(INVITE_COLUMNS + ', organizations(name, status)')
            .eq('email', email)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .is('declined_at', null)
            .gt('expires_at', new Date(now()).toISOString())
            .neq('org_id', actor.profile.org_id)
            .order('created_at', { ascending: false });
        if (error) throw error;
        const rows = (data || []).filter(invite => !invite.organizations || invite.organizations.status !== 'blocked');
        const inviters = await emailsById(rows.map(invite => invite.invited_by));
        return {
            invites: rows.map(invite => ({
                invite_id: invite.id,
                token: signedInviteToken(invite),
                email: invite.email,
                org_name: (invite.organizations && invite.organizations.name) || '',
                inviter_email: inviters.get(invite.invited_by) || '',
                expires_at: invite.expires_at
            }))
        };
    }

    async function notifyJoined(actor, orgId) {
        try {
            const { data: org } = await supabase
                .from('organizations')
                .select('name')
                .eq('id', orgId)
                .maybeSingle();
            await sendTelegram(joinedMessage({ email: actor.user.email, orgName: org && org.name }), {
                fetch: deps.fetch,
                env,
                replyMarkup: statusKeyboard(actor.user.id),
                timeoutMs: 3000
            });
        } catch (error) {
            console.warn('join notify failed:', error && error.code);
        }
    }

    async function acceptInvite(actor, body) {
        if (!actor.user.email_confirmed_at) {
            throw new HttpError(403, 'EMAIL_NOT_CONFIRMED', 'Спочатку підтвердьте email за посиланням з листа.', { key: 'srv.err.team.email_not_confirmed' });
        }
        const token = String(body.token || '');
        if (token.length < 32 || token.length > 512) {
            throw new HttpError(400, 'BAD_INVITE_TOKEN', 'Некоректне посилання запрошення.', { key: 'srv.err.team.invite_link_invalid' });
        }

        let hash;
        if (token.startsWith('v2.')) {
            const invite = await loadSignedInvite(token);
            hash = invite.token_hash;
        } else {
            hash = tokenHash(token);
        }

        const { data, error } = await supabase
            .rpc('accept_org_invite', {
                p_token_hash: hash,
                p_user_id: actor.user.id,
                p_email: actor.user.email || ''
            })
            .single();

        if (error) {
            const mapped = inviteRpcHttpError(error.message);
            if (mapped) throw mapped;
            throw error;
        }

        if (data.org_id !== actor.profile.org_id || actor.profile.member_status !== 'active') {
            await notifyJoined(actor, data.org_id);
        }
        return { ok: true, org_id: data.org_id, org_role: data.org_role };
    }

    async function declineInvite(actor, body) {
        const invite = await loadSignedInvite(body.token);
        const email = String(actor.user.email || '').trim().toLowerCase();
        if (email !== String(invite.email || '').trim().toLowerCase()) {
            throw new HttpError(403, 'INVITE_EMAIL_MISMATCH', 'Запрошення призначене для іншого email.', { key: 'srv.err.team.invite_email_mismatch' });
        }
        const status = inviteStatus(invite, now());
        if (STATUS_ERRORS[status]) throw STATUS_ERRORS[status]();

        const { data: declined, error } = await supabase
            .from('org_invites')
            .update({ declined_at: new Date(now()).toISOString() })
            .eq('id', invite.id)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .is('declined_at', null)
            .select('id')
            .maybeSingle();
        if (error) throw error;
        if (!declined) {
            throw new HttpError(409, 'INVITE_CHANGED', 'Запрошення вже прийнято або відкликано.', { key: 'srv.err.team.invite_changed' });
        }
        await audit(actor.user.id, invite.org_id, 'decline_invite', 'org_invites', invite.id, { email });
        return { ok: true, invite_id: invite.id };
    }

    async function changeRole(actor, body) {
        requireOwner(actor);
        const userId = String(body.user_id || '');
        const role = String(body.org_role || '');
        if (!userId || !TEAM_ROLES.has(role)) {
            throw new HttpError(400, 'BAD_ROLE_CHANGE', 'Некоректний користувач або роль.', { key: 'srv.err.team.bad_role_change' });
        }

        const { data: target, error: targetError } = await supabase
            .from('profiles')
            .select('id, org_role, member_status')
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id)
            .single();
        if (targetError || !target) {
            throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Учасника не знайдено.', { key: 'srv.err.team.member_not_found' });
        }

        if (role === 'owner' && target.member_status === 'active' && target.org_role !== 'owner') {
            const others = await activeOwnerCount(actor.profile.org_id, userId);
            if (secondActiveOwnerBlocked(others)) {
                throw new HttpError(409, 'SECOND_ACTIVE_OWNER', 'У компанії вже є активний власник.', { key: 'srv.err.team.second_active_owner' });
            }
        }

        const wasActiveLogist = target.org_role === 'logist' && target.member_status === 'active';
        const becomesActiveLogist = role === 'logist' && target.member_status === 'active';
        if (becomesActiveLogist) {
            const seats = await teamSeatUsage(actor.profile.org_id);
            if (activationExceedsLogistCap({
                activeLogists: seats.logists,
                pendingInvites: seats.pending,
                wasActiveLogist
            })) {
                throw new HttpError(409, 'MEMBER_LIMIT', `Уже зайнято ${seats.used} з ${seats.limit} логістів.`, { key: 'srv.err.team.seats_taken', params: { used: seats.used, limit: seats.limit } });
            }
        }

        const { error } = await supabase
            .from('profiles')
            .update({ org_role: role })
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id);
        if (error) {
            const mapped = profileWriteError(error, 'Не можна понизити останнього активного власника.', 'srv.err.team.last_owner_demote');
            if (mapped) throw mapped;
            throw error;
        }

        await audit(actor.user.id, actor.profile.org_id, 'change_member_role', 'profiles', userId, {
            old: target.org_role,
            new: role
        });
        return { ok: true, user_id: userId, org_role: role };
    }

    async function disableMember(actor, body) {
        requireOwner(actor);
        const userId = String(body.user_id || '');
        if (!userId || userId === actor.user.id) {
            throw new HttpError(400, 'BAD_DISABLE_TARGET', 'Не можна відключити власний поточний доступ.', { key: 'srv.err.team.bad_disable_target' });
        }

        const { data: target, error: targetError } = await supabase
            .from('profiles')
            .select('id, org_role, member_status')
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id)
            .single();
        if (targetError || !target) {
            throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Учасника не знайдено.', { key: 'srv.err.team.member_not_found' });
        }
        const update = supabase
            .from('profiles')
            .update({ member_status: 'disabled' })
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id);
        const { data: disabled, error } = await update
            .select('id')
            .maybeSingle();
        if (error) {
            const mapped = profileWriteError(error, 'Не можна відключити останнього активного власника.', 'srv.err.team.last_owner_disable');
            if (mapped) throw mapped;
            throw error;
        }
        if (!disabled) {
            throw new HttpError(409, 'MEMBER_ROLE_CHANGED', 'Роль учасника вже змінилася. Оновіть список команди.', { key: 'srv.err.team.member_role_changed' });
        }

        await audit(actor.user.id, actor.profile.org_id, 'disable_member', 'profiles', userId, {
            org_role: target.org_role
        });
        return { ok: true, user_id: userId };
    }

    async function enableMember(actor, body) {
        requireOwner(actor);
        const userId = String(body.user_id || '');
        if (!userId || userId === actor.user.id) {
            throw new HttpError(400, 'BAD_ENABLE_TARGET', 'Некоректний учасник.', { key: 'srv.err.team.bad_enable_target' });
        }

        const { data: target, error: targetError } = await supabase
            .from('profiles')
            .select('id, org_role, member_status')
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id)
            .single();
        if (targetError || !target) {
            throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Учасника не знайдено.', { key: 'srv.err.team.member_not_found' });
        }
        if (target.member_status === 'active') {
            return { ok: true, user_id: userId, member_status: 'active' };
        }

        if (target.org_role === 'owner') {
            const others = await activeOwnerCount(actor.profile.org_id, userId);
            if (secondActiveOwnerBlocked(others)) {
                throw new HttpError(409, 'SECOND_ACTIVE_OWNER', 'У компанії вже є активний власник.', { key: 'srv.err.team.second_active_owner' });
            }
        }

        if (target.org_role === 'logist') {
            const seats = await teamSeatUsage(actor.profile.org_id);
            if (activationExceedsLogistCap({
                activeLogists: seats.logists,
                pendingInvites: seats.pending,
                wasActiveLogist: false
            })) {
                throw new HttpError(409, 'MEMBER_LIMIT', `Уже зайнято ${seats.used} з ${seats.limit} логістів.`, { key: 'srv.err.team.seats_taken', params: { used: seats.used, limit: seats.limit } });
            }
        }

        const { data: enabled, error } = await supabase
            .from('profiles')
            .update({ member_status: 'active' })
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id)
            .eq('member_status', 'disabled')
            .select('id')
            .maybeSingle();
        if (error) {
            const mapped = profileWriteError(error, 'Не можна увімкнути цього учасника.', 'srv.err.team.enable_member');
            if (mapped) throw mapped;
            throw error;
        }
        if (!enabled) {
            throw new HttpError(409, 'MEMBER_ROLE_CHANGED', 'Статус учасника вже змінився. Оновіть список команди.', { key: 'srv.err.team.member_status_changed' });
        }

        await audit(actor.user.id, actor.profile.org_id, 'enable_member', 'profiles', userId, {
            org_role: target.org_role
        });
        return { ok: true, user_id: userId, member_status: 'active' };
    }

    async function revokeInvite(actor, body) {
        requireOwner(actor);
        const inviteId = String(body.invite_id || '');
        const { data: invite, error: inviteError } = await supabase
            .from('org_invites')
            .select('id, org_role')
            .eq('id', inviteId)
            .eq('org_id', actor.profile.org_id)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .single();
        if (inviteError || !invite) {
            throw new HttpError(404, 'INVITE_NOT_FOUND', 'Активне запрошення не знайдено.', { key: 'srv.err.team.invite_not_found' });
        }
        const { data: revoked, error } = await supabase
            .from('org_invites')
            .update({ revoked_at: new Date(now()).toISOString() })
            .eq('id', inviteId)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .select('id')
            .maybeSingle();
        if (error) throw error;
        if (!revoked) {
            throw new HttpError(409, 'INVITE_CHANGED', 'Запрошення вже прийнято або відкликано.', { key: 'srv.err.team.invite_changed' });
        }

        await audit(actor.user.id, actor.profile.org_id, 'revoke_invite', 'org_invites', inviteId);
        return { ok: true, invite_id: inviteId };
    }

    // Works for sent, expired and declined invites: new link, new 7 days, new letter.
    async function resendInvite(actor, body) {
        requireOwner(actor);
        const inviteId = String(body.invite_id || '');
        const { data: existing, error: existingError } = await supabase
            .from('org_invites')
            .select('id, email, org_role')
            .eq('id', inviteId)
            .eq('org_id', actor.profile.org_id)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .single();
        if (existingError || !existing) {
            throw new HttpError(404, 'INVITE_NOT_FOUND', 'Активне запрошення не знайдено.', { key: 'srv.err.team.invite_not_found' });
        }

        const seats = await teamSeatUsage(actor.profile.org_id, inviteId);
        if (seats.used >= seats.limit) {
            throw new HttpError(409, 'MEMBER_LIMIT', `Уже зайнято ${seats.used} з ${seats.limit} логістів.`, { key: 'srv.err.team.seats_taken', params: { used: seats.used, limit: seats.limit } });
        }
        await assertInviteRate(actor.profile.org_id);

        const at = new Date(now());
        const { data: invite, error } = await supabase
            .from('org_invites')
            .update({
                token_hash: tokenHash(randomBytes(32).toString('base64url')),
                created_at: at.toISOString(),
                expires_at: new Date(at.getTime() + INVITE_TTL_MS).toISOString(),
                declined_at: null
            })
            .eq('id', inviteId)
            .eq('org_id', actor.profile.org_id)
            .is('accepted_at', null)
            .is('revoked_at', null)
            .select('id, email, org_role, expires_at')
            .maybeSingle();
        if (error) {
            const mapped = inviteRpcHttpError(error.message);
            if (mapped) throw mapped;
            throw error;
        }
        if (!invite) {
            throw new HttpError(409, 'INVITE_CHANGED', 'Запрошення вже прийнято або відкликано.', { key: 'srv.err.team.invite_changed' });
        }

        const url = inviteUrl(invite, actor.req);
        const delivery = await deliverInvite(invite, url, actor);
        await audit(actor.user.id, actor.profile.org_id, 'resend_invite', 'org_invites', invite.id, {
            delivery,
            expires_at: invite.expires_at
        });
        return {
            ok: true,
            invite_id: invite.id,
            expires_at: invite.expires_at,
            delivery,
            invite_url: url
        };
    }

    async function setWorkMode(actor, body) {
        requireOwner(actor);
        const mode = String(body.work_mode || '');
        if (!['solo', 'team'].includes(mode)) {
            throw new HttpError(400, 'BAD_WORK_MODE', 'Некоректний режим роботи.', { key: 'srv.err.team.bad_work_mode' });
        }
        const previous = actor.profile.organizations.work_mode || 'solo';
        if (mode === previous) return { ok: true, work_mode: mode };

        const { error } = await supabase
            .from('organizations')
            .update({ work_mode: mode })
            .eq('id', actor.profile.org_id);
        if (error) {
            if (String(error.message).includes('SOLO_HAS_ACTIVE_MEMBERS')) {
                throw new HttpError(409, 'SOLO_HAS_ACTIVE_MEMBERS', 'Спочатку відключіть інших активних учасників.', { key: 'srv.err.team.solo_has_active_members' });
            }
            throw error;
        }
        await audit(actor.user.id, actor.profile.org_id, 'set_work_mode', 'organizations', actor.profile.org_id, {
            old: previous,
            new: mode
        });
        return { ok: true, work_mode: mode };
    }

    async function setVisibility(actor, body) {
        requireOwner(actor);
        const enabled = body.logists_see_all === true;
        const { error } = await supabase.rpc('set_logists_visibility', {
            p_org_id: actor.profile.org_id,
            p_enabled: enabled
        });
        if (error) throw error;

        await audit(actor.user.id, actor.profile.org_id, 'set_logists_visibility', 'company_settings', actor.profile.org_id, {
            logists_see_all: enabled
        });
        return { ok: true, logists_see_all: enabled };
    }

    // ---- Погодження заявок (календар «Заявки»). Роль перевіряється тут і тригером бази. ----
    // Директор Контроль+ (org_directors) працює із заявками своєї компанії, хоч його профіль в іншій організації:
    // options.allowDirector дозволяє знайти заявку за id і підтвердити членство в org_directors.
    async function isOrgDirector(orgId, userId) {
        const { data, error } = await supabase
            .from('org_directors')
            .select('user_id')
            .eq('org_id', orgId)
            .eq('user_id', userId)
            .maybeSingle();
        return !error && Boolean(data);
    }

    async function loadCalculation(actor, id, options = {}) {
        const calcId = String(id || '');
        if (!UUID_RE.test(calcId)) throw new HttpError(400, 'BAD_CALC_ID', 'Некоректна заявка.', { key: 'srv.err.team.bad_calc_id' });
        const { data, error } = await supabase
            .from('calculations')
            .select('id, org_id, user_id, status, inputs, results')
            .eq('id', calcId)
            .eq('org_id', actor.profile.org_id)
            .maybeSingle();
        if (error) throw error;
        if (data) return data;
        if (options.allowDirector) {
            const { data: foreign, error: foreignError } = await supabase
                .from('calculations')
                .select('id, org_id, user_id, status, inputs, results')
                .eq('id', calcId)
                .maybeSingle();
            if (foreignError) throw foreignError;
            if (foreign && foreign.org_id !== actor.profile.org_id && await isOrgDirector(foreign.org_id, actor.user.id)) {
                return { ...foreign, viaDirector: true };
            }
        }
        throw new HttpError(404, 'CALC_NOT_FOUND', 'Заявку не знайдено.', { key: 'srv.err.team.calc_not_found' });
    }

    function approvalContext(actor, calc) {
        return {
            role: actor.profile.org_role,
            isAuthor: calc.user_id === actor.user.id,
            soloMode: (actor.profile.organizations && actor.profile.organizations.work_mode) === 'solo'
        };
    }

    async function loadApprovalMode(orgId) {
        const { data, error } = await supabase.from('company_settings').select('settings').eq('org_id', orgId).maybeSingle();
        if (error || !data) return normalizeApprovalMode(null);
        return normalizeApprovalMode(data.settings && data.settings.approval_mode);
    }

    async function loadCanAccept(orgId, userId) {
        const { data, error } = await supabase
            .from('org_member_permissions')
            .select('can_accept')
            .eq('org_id', orgId)
            .eq('user_id', userId)
            .maybeSingle();
        return !error && Boolean(data) && data.can_accept === true;
    }

    // Те саме, що approvalContext, плюс режим прийняття і право логіста (потрібні лише для рішень і скасування).
    async function approvalDecisionContext(actor, calc) {
        const viaDirector = calc.viaDirector === true;
        const ctx = viaDirector
            ? { role: 'director', isAuthor: false, soloMode: false }
            : approvalContext(actor, calc);
        if (viaDirector) {
            const { data } = await supabase.from('organizations').select('work_mode').eq('id', calc.org_id).maybeSingle();
            ctx.soloMode = Boolean(data) && data.work_mode === 'solo';
        }
        if (ctx.role === 'logist') {
            ctx.approvalMode = await loadApprovalMode(calc.org_id);
            ctx.canAccept = ctx.approvalMode === 'logist_can_accept' && await loadCanAccept(calc.org_id, actor.user.id);
        }
        return ctx;
    }

    function denyFrom(plan) {
        return new HttpError(plan.status, plan.code, plan.message);
    }

    function approvalDbError(error) {
        const text = String((error && (error.message || error.code)) || '');
        if (text.includes('CANCEL_REASON_REQUIRED')) return new HttpError(400, 'CANCEL_REASON_REQUIRED', 'Вкажіть причину скасування.', { key: 'srv.err.team.cancel_reason_required' });
        if (text.includes('DONE_CANNOT_CANCEL')) return new HttpError(403, 'DONE_LOCKED', 'Виконану заявку скасувати не можна.', { key: 'srv.err.team.done_locked' });
        if (text.includes('CANCELLED_FINAL')) return new HttpError(409, 'CANCELLED_FINAL', 'Скасована заявка більше не змінюється.', { key: 'srv.err.team.cancelled_final' });
        if (String(error && error.code) === '42501' || text.includes('APPROVAL_FORBIDDEN')) {
            return new HttpError(403, 'APPROVAL_FORBIDDEN', 'Немає прав на цю зміну статусу.', { key: 'srv.err.team.approval_forbidden' });
        }
        return null;
    }

    async function moveCalculation(actor, calc, to, extra = {}, opts = {}) {
        // Тріал скінчився без оплати — лише читання: статуси заявок не змінюємо (у БД те саме: 42501 TRIAL_EXPIRED).
        if (await isOrgReadOnly(supabase, calc.org_id, null)) {
            const payFirst = (await loadOrgContract(supabase, calc.org_id)) === null;
            if (isKpRequest(actor.req, actor.user)) throw new HttpError(403, 'TRIAL_EXPIRED', KP_TRIAL_EXPIRED_TEXT, { key: 'srv.err.trial.expired_kp' });
            const next = payFirst ? 'Оплатіть тариф' : 'Замовте договір'; // i18n-keep: український дефолт тексту, переклад — ключі trial_expired_pay / trial_expired_contract
            throw new HttpError(403, 'TRIAL_EXPIRED', 'Тріал закінчився: акаунт у режимі «лише читання». ' + next + ', щоб змінювати заявки.', { key: payFirst ? 'srv.err.team.trial_expired_pay' : 'srv.err.team.trial_expired_contract' });
            // i18n-keep: український дефолт складається з тих самих двох фраз, що й англійські ключі
        }
        const plan = planTransition(await approvalDecisionContext(actor, calc), calc.status, to, opts);
        if (!plan.ok) throw denyFrom(plan);
        const stamp = new Date(now()).toISOString();
        const patch = { status: to, ...extra };
        if (to === 'pending') Object.assign(patch, { submitted_at: stamp, decided_by: null, decided_at: null, reject_reason: null });
        if (to === 'accepted' || to === 'rejected') {
            patch.decided_by = actor.user.id;
            patch.decided_at = stamp;
        }
        if (to === 'cancelled') {
            patch.cancel_reason = cleanCancelReason(opts.reason);
            patch.cancelled_by = actor.user.id;
            patch.cancelled_at = stamp;
        }
        // .eq('status', ...) не дає двом рішенням затертись: хто встиг першим, той і вирішив.
        const { data, error } = await supabase
            .from('calculations')
            .update(patch)
            .eq('id', calc.id)
            .eq('org_id', calc.org_id)
            .eq('status', calc.status)
            .select('id, status')
            .maybeSingle();
        if (error) throw approvalDbError(error) || error;
        if (!data) throw new HttpError(409, 'STATUS_CHANGED', 'Статус заявки вже змінився. Оновіть сторінку.', { key: 'srv.err.team.status_changed' });
        await audit(actor.user.id, calc.org_id, 'calc_' + to, 'calculations', calc.id, { from: calc.status, to, ...(to === 'cancelled' ? { reason: patch.cancel_reason } : {}) });
        const out = { ok: true, id: calc.id, status: data.status };
        // Номер реєстру присвоює база при першому переході в accepted. До міграції колонки немає — без номера.
        if (to === 'accepted' || to === 'done') {
            const { data: numbered, error: numberError } = await supabase.from('calculations').select('registry_no').eq('id', calc.id).maybeSingle();
            if (!numberError && numbered && numbered.registry_no) out.registry_no = numbered.registry_no;
        }
        return out;
    }

    async function submitCalc(actor, body) {
        const calc = await loadCalculation(actor, body.id);
        return moveCalculation(actor, calc, 'pending');
    }

    // Погоджений директором варіант маршруту. Заявка зберігає всі варіанти Google (inputs.routeVariants, їх км зафіксовані
    // під час розрахунку логіста) і вибір логіста (inputs.routeVariant.index). Від клієнта приходить лише номер варіанта:
    // км беруться зі збереженого варіанта, а вся заявка (пальне, AdBlue, витрати, прибуток) перераховується тією самою
    // функцією, що й POST /api/calculate. Збережені цифри прибутку з routeVariants і results не використовуються.
    // У approved_variant лишаються обидва набори: варіант логіста й погоджений. Стара заявка без варіантів погоджується як раніше.
    const APPROVED_RESULT_KEYS = ['grossIncome', 'marginalIncome', 'ebitda', 'netProfit', 'profitabilityPct', 'fuelAndAdblueTotal'];

    async function loadCalcVehicles(calc, actor) {
        const { data, error } = await supabase.from('calc_vehicles').select('calc_id, vehicle_id, tonnage, snapshot').eq('calc_id', calc.id);
        // До міграції calc_vehicles таблиці немає: тоді авто беремо з inputs.vehicles, якщо вони там є.
        if (error || !Array.isArray(data)) return [];
        return data.map((row) => {
            const snap = row.snapshot && typeof row.snapshot === 'object' ? row.snapshot : {};
            return { ...(snap.resolved || {}), id: row.vehicle_id, label: snap.label || 'Авто', tonnage: Number(row.tonnage), snapshot: snap }; // i18n-keep: дані: назва авто за замовчуванням у збереженому рейсі
        });
    }

    function variantKm(variant) {
        const main = Number(variant.mainKm !== undefined ? variant.mainKm : variant.km);
        const podacha = Number(variant.podachaKm) || 0;
        return main > 0 && podacha >= 0 ? { dist: main, podachaDist: podacha } : null;
    }

    function variantSummary(variant, km, results) {
        const out = { index: variant.index, km: km.dist, minutes: variant.minutes, podachaKm: km.podachaDist, summary: variant.summary || '' };
        for (const key of APPROVED_RESULT_KEYS) if (results[key] !== undefined) out[key] = results[key];
        return out;
    }

    async function approvedRoutePatch(calc, rawIndex, actor) {
        const inputs = calc.inputs && typeof calc.inputs === 'object' ? calc.inputs : {};
        const variants = Array.isArray(inputs.routeVariants) ? inputs.routeVariants : [];
        if (!variants.length) return {};
        const logistIndex = inputs.routeVariant && Number.isInteger(inputs.routeVariant.index) ? inputs.routeVariant.index : 0;
        const asked = rawIndex === undefined || rawIndex === null ? logistIndex : rawIndex;
        const find = (index) => (Number.isInteger(index) ? variants.find((item) => item && item.index === index) : null);
        const chosen = find(asked);
        const logist = find(logistIndex);
        if (!chosen || !logist) throw new HttpError(400, 'BAD_VARIANT', 'Такого варіанта маршруту в заявці немає.', { key: 'srv.err.team.bad_variant' });
        const chosenKm = variantKm(chosen);
        const logistKm = variantKm(logist);
        // Варіант логіста мав дати ті самі км, що лежать у розрахунку заявки: інакше збережені варіанти не відповідають їй.
        const sameKm = logistKm && logistKm.dist === Number(inputs.dist) && logistKm.podachaDist === (Number(inputs.podachaDist) || 0);
        if (!chosenKm || !sameKm) throw new HttpError(400, 'BAD_VARIANT', 'Збережені варіанти маршруту не збігаються з розрахунком заявки.', { key: 'srv.err.team.variant_mismatch' });

        const vehicles = await loadCalcVehicles(calc, actor);
        const run = (km) => {
            const done = recalculateRequest({ ...inputs, ...km }, vehicles.length ? vehicles : inputs.vehicles);
            if (!done.result) throw new HttpError(400, 'RECALC_FAILED', done.error || 'Не вдалося перерахувати заявку.', done.error ? undefined : { key: 'srv.err.team.recalc_failed' });
            return done.result;
        };
        const logistResults = run(logistKm);
        const chosenResults = chosen.index === logist.index ? logistResults : run(chosenKm);

        const logistSummary = variantSummary(logist, logistKm, logistResults);
        const approvedSummary = variantSummary(chosen, chosenKm, chosenResults);
        const oldResults = calc.results && typeof calc.results === 'object' ? calc.results : {};
        return {
            approved_variant: {
                ...approvedSummary,
                logistIndex: logist.index,
                logist: logistSummary,
                approved: approvedSummary,
                decidedBy: actor.user.id,
                decidedAt: new Date(now()).toISOString()
            },
            inputs: { ...inputs, dist: chosenKm.dist, podachaDist: chosenKm.podachaDist },
            results: { ...oldResults, ...chosenResults, dist: chosenKm.dist, podachaDist: chosenKm.podachaDist }
        };
    }

    async function decideCalc(actor, body) {
        const decision = String(body.decision || '');
        if (decision !== 'accepted' && decision !== 'rejected') {
            throw new HttpError(400, 'BAD_DECISION', 'Невідоме рішення.', { key: 'srv.err.team.bad_decision' });
        }
        const calc = await loadCalculation(actor, body.id, { allowDirector: true });
        const extra = decision === 'rejected' ? { reject_reason: cleanRejectReason(body.reason) } : { reject_reason: null };
        if (decision === 'accepted') Object.assign(extra, await approvedRoutePatch(calc, body.variantIndex, actor));
        return moveCalculation(actor, calc, decision, extra);
    }

    async function completeCalc(actor, body) {
        const calc = await loadCalculation(actor, body.id, { allowDirector: true });
        return moveCalculation(actor, calc, 'done');
    }

    // Скасування прийнятої заявки: owner, директор або логіст із правом; причина обов'язкова (CANCEL_REASON_REQUIRED, 400).
    async function cancelCalc(actor, body) {
        const calc = await loadCalculation(actor, body.id, { allowDirector: true });
        return moveCalculation(actor, calc, 'cancelled', {}, { reason: body.reason });
    }

    // Режим прийняття заявок (лише «Команда»): owner_only | logist_can_accept. Запис через RPC set_approval_mode (service_role).
    async function setApprovalMode(actor, body) {
        requireOwner(actor);
        const mode = String(body.approval_mode || '');
        if (!APPROVAL_MODES.includes(mode)) throw new HttpError(400, 'BAD_APPROVAL_MODE', 'Невідомий режим прийняття заявок.', { key: 'srv.err.team.bad_approval_mode' });
        if ((actor.profile.organizations && actor.profile.organizations.work_mode) !== 'team') {
            throw new HttpError(409, 'TEAM_MODE_ONLY', 'Режим прийняття заявок налаштовується лише в режимі «Команда».', { key: 'srv.err.team.team_mode_only' });
        }
        const { error } = await supabase.rpc('set_approval_mode', { p_org: actor.profile.org_id, p_mode: mode });
        if (error) throw error;
        await audit(actor.user.id, actor.profile.org_id, 'set_approval_mode', 'company_settings', actor.profile.org_id, { approval_mode: mode });
        return { ok: true, approval_mode: mode };
    }

    async function deleteCalc(actor, body) {
        const calc = await loadCalculation(actor, body.id);
        const plan = planDelete(approvalContext(actor, calc), calc.status);
        if (!plan.ok) throw denyFrom(plan);
        const { data, error } = await supabase
            .from('calculations')
            .delete()
            .eq('id', calc.id)
            .eq('org_id', actor.profile.org_id)
            .not('status', 'in', '(accepted,done)')
            .select('id');
        if (error) throw error;
        if (!data || !data.length) throw new HttpError(409, 'STATUS_CHANGED', 'Статус заявки вже змінився. Оновіть сторінку.', { key: 'srv.err.team.status_changed' });
        await audit(actor.user.id, actor.profile.org_id, 'calc_deleted', 'calculations', calc.id, { status: calc.status });
        return { ok: true, id: calc.id };
    }

    // Оновлення чернетки / відхиленої заявки на тому ж id (клієнт може лише міняти status, тому вміст пише сервер).
    // calc_vehicles перезаписуються з inputs.vehicles; id, org_id, user_id і статус не змінюються.
    async function updateCalc(actor, body) {
        const calc = await loadCalculation(actor, body.id);
        const plan = planUpdate(approvalContext(actor, calc), calc.status);
        if (!plan.ok) throw denyFrom(plan);
        const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
        const name = String(body.name == null ? '' : body.name).trim().slice(0, 500);
        if (!name || !isObj(body.inputs) || !isObj(body.results)) throw new HttpError(400, 'BAD_CALC', 'Некоректні дані заявки.', { key: 'srv.err.team.bad_calc' });
        // 1. Уся валідація — до першого запису.
        if (JSON.stringify(body.inputs).length > CALC_JSON_MAX || JSON.stringify(body.results).length > CALC_JSON_MAX) {
            throw new HttpError(413, 'CALC_TOO_LARGE', 'Заявка завелика.', { key: 'srv.err.team.calc_too_large' });
        }
        const vehicles = Array.isArray(body.inputs.vehicles) ? body.inputs.vehicles : [];
        if (vehicles.length > CALC_VEHICLES_MAX) throw new HttpError(400, 'CALC_TOO_MANY_VEHICLES', 'У заявці забагато авто.', { key: 'srv.err.team.calc_too_many_vehicles' });
        const rows = vehicles
            .filter((v) => v && UUID_RE.test(String(v.id || '')) && Number(v.tonnage) > 0)
            .map((v) => ({ calc_id: calc.id, vehicle_id: v.id, tonnage: Number(v.tonnage), snapshot: isObj(v.snapshot) ? v.snapshot : {} }));
        if (rows.some((r) => JSON.stringify(r.snapshot).length > CALC_SNAPSHOT_MAX)) {
            throw new HttpError(413, 'CALC_TOO_LARGE', 'Дані авто в заявці завеликі.', { key: 'srv.err.team.calc_vehicles_too_large' });
        }
        // calc_vehicles_guard пропускає service role, тож належність авто організації перевіряємо тут.
        const carIds = [...new Set(rows.map((r) => r.vehicle_id))];
        if (carIds.length) {
            const { data: own, error: ownError } = await supabase
                .from('fleet_vehicles')
                .select('id')
                .eq('org_id', actor.profile.org_id)
                .in('id', carIds);
            if (ownError) throw ownError;
            const have = new Set((own || []).map((r) => r.id));
            if (carIds.some((id) => !have.has(id))) throw new HttpError(403, 'CALC_VEHICLE_FORBIDDEN', 'Авто не належить вашій компанії.', { key: 'srv.err.team.calc_vehicle_forbidden' });
        }
        // 2. Заявка.
        const { data, error } = await supabase
            .from('calculations')
            .update({ name, inputs: body.inputs, results: body.results })
            .eq('id', calc.id)
            .eq('org_id', actor.profile.org_id)
            .eq('status', calc.status)
            .select('id, status')
            .maybeSingle();
        if (error) throw error;
        if (!data) throw new HttpError(409, 'STATUS_CHANGED', 'Статус заявки вже змінився. Оновіть сторінку.', { key: 'srv.err.team.status_changed' });
        // 3. Авто: таблиці може не бути до міграції (42P01 / PGRST205), будь-яка інша помилка — 500.
        let vehiclesSaved = true;
        const missing = (e) => /42P01|PGRST205/.test(String((e && (e.code || e.message)) || ''));
        const vehicleFail = (e) => {
            if (missing(e)) { vehiclesSaved = false; return; }
            console.error('team api: calc_update vehicles:', e);
            throw new HttpError(500, 'CALC_VEHICLES_FAILED', 'Заявку збережено, але авто до неї не прив’язались. Спробуйте ще раз.', { key: 'srv.err.team.calc_vehicles_failed' });
        };
        const del = await supabase.from('calc_vehicles').delete().eq('calc_id', calc.id);
        if (del && del.error) vehicleFail(del.error);
        else if (rows.length) {
            const ins = await supabase.from('calc_vehicles').insert(rows);
            if (ins && ins.error) vehicleFail(ins.error);
        }
        await audit(actor.user.id, actor.profile.org_id, 'calc_updated', 'calculations', calc.id, { status: calc.status });
        return { ok: true, id: calc.id, status: data.status, vehiclesSaved };
    }

    async function loadPermissionRows(orgId) {
        const { data, error } = await supabase
            .from('org_member_permissions')
            .select('user_id, can_acts, can_sign, can_fleet, can_clients, can_contracts, can_accept')
            .eq('org_id', orgId);
        // До міграції таблиці (чи колонки can_accept) немає: показуємо значення за замовчуванням.
        if (error) return new Map();
        return new Map((data || []).map(row => [row.user_id, row]));
    }

    function permissionsOf(member, rows) {
        if (member.org_role === 'owner') return { ...ALL_PERMISSIONS };
        const row = rows.get(member.id);
        if (!row) return { ...DEFAULT_MEMBER_PERMISSIONS };
        const out = {};
        for (const key of MEMBER_PERMISSIONS) out[key] = row['can_' + key] === true;
        return out;
    }

    // Права логіста змінює лише директор. Це лише запис: перевірку виконує база (member_can у тригерах/RPC).
    async function setPermissions(actor, body) {
        requireOwner(actor);
        const userId = String(body.user_id || '');
        if (!UUID_PATTERN.test(userId)) throw new HttpError(400, 'BAD_MEMBER', 'Некоректний учасник.', { key: 'srv.err.team.bad_enable_target' });
        const patch = body.permissions;
        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
            throw new HttpError(400, 'BAD_PERMISSIONS', 'Не вказано права.', { key: 'srv.err.team.bad_permissions' });
        }
        const keys = Object.keys(patch);
        if (!keys.length || keys.some(key => !MEMBER_PERMISSIONS.includes(key) || typeof patch[key] !== 'boolean')) {
            throw new HttpError(400, 'BAD_PERMISSIONS', 'Невідоме право або значення не true/false.', { key: 'srv.err.team.unknown_permission' });
        }
        const { data: target, error: targetError } = await supabase
            .from('profiles')
            .select('id, org_role, member_status')
            .eq('id', userId)
            .eq('org_id', actor.profile.org_id)
            .maybeSingle();
        if (targetError) throw targetError;
        if (!target) throw new HttpError(404, 'MEMBER_NOT_FOUND', 'Учасника не знайдено.', { key: 'srv.err.team.member_not_found' });
        if (target.org_role !== 'logist') {
            throw new HttpError(400, 'OWNER_ALL_RIGHTS', 'Директор має всі права завжди.', { key: 'srv.err.team.owner_all_rights' });
        }
        const rows = await loadPermissionRows(actor.profile.org_id);
        const next = { ...permissionsOf(target, rows), ...patch };
        const row = {
            org_id: actor.profile.org_id,
            user_id: userId,
            can_acts: next.acts,
            can_sign: next.sign,
            can_fleet: next.fleet,
            can_clients: next.clients,
            can_contracts: next.contracts,
            updated_by: actor.user.id,
            updated_at: new Date(now()).toISOString()
        };
        let { error } = await supabase
            .from('org_member_permissions')
            .upsert({ ...row, can_accept: next.accept }, { onConflict: 'org_id,user_id' });
        // Колонки can_accept ще немає (міграція реєстру не застосована): решта прав зберігається як раніше, accept = false.
        if (error && /can_accept|42703|PGRST204/.test(String(error.message || error.code || '')) && next.accept !== true) {
            ({ error } = await supabase.from('org_member_permissions').upsert(row, { onConflict: 'org_id,user_id' }));
        }
        if (error) throw error;
        await audit(actor.user.id, actor.profile.org_id, 'set_member_permissions', 'profiles', userId, { permissions: next });
        return { ok: true, user_id: userId, permissions: next };
    }

    // Сповіщення директору (пишуться тригерами бази). Список + лічильник непрочитаних.
    // Чия це черга сповіщень: власник бачить сповіщення компанії (без адресата) і адресовані йому; логіст — адресовані йому
    // (approval_decided: заявку прийнято / відхилено / скасовано) і, якщо може приймати заявки (режим logist_can_accept + право
    // accept), approval_pending без адресата — як політика org_notifications_select. Колонки recipient_id ще немає (до міграції
    // реєстру) — власник бачить усе, як раніше, логіст нічого.
    const NOTIFICATION_NO_COLUMN = /recipient_id|42703|PGRST204/;
    const NOTIFICATION_NO_TABLE = /org_notifications|relation|schema cache|42P01|PGRST205/i;
    function scopeNotifications(query, actor, withRecipient, seesPending = false) {
        const owner = actor.profile.org_role === 'owner';
        if (!withRecipient) return owner ? query : null;
        if (owner) return query.or('recipient_id.is.null,recipient_id.eq.' + actor.user.id);
        if (seesPending) return query.or('recipient_id.eq.' + actor.user.id + ',and(recipient_id.is.null,kind.eq.approval_pending)');
        return query.eq('recipient_id', actor.user.id);
    }

    // Логіст бачить заявки на погодженні лише з правом приймати в режимі logist_can_accept.
    async function logistSeesPending(actor) {
        if (actor.profile.org_role !== 'logist') return false;
        if (await loadApprovalMode(actor.profile.org_id) !== 'logist_can_accept') return false;
        return loadCanAccept(actor.profile.org_id, actor.user.id);
    }

    async function listNotifications(actor, body) {
        const orgId = actor.profile.org_id;
        const limit = Math.max(1, Math.min(NOTIFICATIONS_LIMIT, Number(body && body.limit) || 50));
        const seesPending = await logistSeesPending(actor);
        const run = async (withRecipient) => {
            const base = supabase
                .from('org_notifications')
                .select('id, kind, ref_kind, ref_id, actor_id, meta, created_at, read_at')
                .eq('org_id', orgId);
            const scoped = scopeNotifications(base, actor, withRecipient, seesPending);
            if (!scoped) return { data: [], error: null };
            return scoped.order('created_at', { ascending: false }).limit(limit);
        };
        let withRecipient = true;
        let { data, error } = await run(true);
        if (error && NOTIFICATION_NO_COLUMN.test(String(error.message || error.code || ''))) {
            withRecipient = false;
            ({ data, error } = await run(false));
        }
        if (error) {
            // До міграції таблиці немає: порожній список замість помилки.
            if (NOTIFICATION_NO_TABLE.test(String(error.message || error.code || ''))) {
                return { items: [], unread: 0 };
            }
            throw error;
        }
        const unreadBase = supabase
            .from('org_notifications')
            .select('id')
            .eq('org_id', orgId)
            .is('read_at', null);
        const unreadScoped = scopeNotifications(unreadBase, actor, withRecipient);
        const { data: unreadRows, error: unreadError } = unreadScoped ? await unreadScoped.limit(1000) : { data: [], error: null };
        if (unreadError) throw unreadError;
        const actorIds = [...new Set((data || []).map(item => item.actor_id).filter(Boolean))];
        const emails = new Map();
        if (actorIds.length) {
            const { data: people } = await supabase.from('profiles').select('id, email').in('id', actorIds).eq('org_id', orgId);
            for (const person of people || []) emails.set(person.id, person.email || '');
        }
        return {
            items: (data || []).map(item => ({ ...item, actor_email: emails.get(item.actor_id) || '' })),
            unread: (unreadRows || []).length
        };
    }

    async function markNotificationsRead(actor, body) {
        const all = body && body.all === true;
        const ids = Array.isArray(body && body.ids) ? body.ids : [];
        if (!all && (!ids.length || ids.length > NOTIFICATIONS_LIMIT || ids.some(id => !UUID_PATTERN.test(String(id))))) {
            throw new HttpError(400, 'BAD_NOTIFICATIONS', 'Не вказано сповіщення.', { key: 'srv.err.team.bad_notifications' });
        }
        const mark = async (withRecipient) => {
            let query = supabase
                .from('org_notifications')
                .update({ read_at: new Date(now()).toISOString(), read_by: actor.user.id })
                .eq('org_id', actor.profile.org_id)
                .is('read_at', null);
            query = scopeNotifications(query, actor, withRecipient);
            if (!query) return { data: [], error: null };
            if (!all) query = query.in('id', ids);
            return query.select('id');
        };
        let { data, error } = await mark(true);
        if (error && NOTIFICATION_NO_COLUMN.test(String(error.message || error.code || ''))) ({ data, error } = await mark(false));
        if (error) throw error;
        return { ok: true, marked: (data || []).length };
    }

    return {
        requireUser,
        setPermissions,
        listNotifications,
        markNotificationsRead,
        submitCalc,
        decideCalc,
        completeCalc,
        cancelCalc,
        setApprovalMode,
        deleteCalc,
        updateCalc,
        listTeam,
        inviteMember,
        inviteInfo,
        myInvites,
        acceptInvite,
        declineInvite,
        changeRole,
        disableMember,
        enableMember,
        revokeInvite,
        resendInvite,
        setWorkMode,
        setVisibility
    };
}

// Actions a disabled member may still call: they concern joining another company.
const INVITEE_ACTIONS = new Set(['accept', 'decline', 'my_invites']);

export function createTeamHandler(deps) {
    const service = createTeamService(deps);
    return async function handler(req, res) {
        // Ліміт запитів за IP; у тестах deps.rateLimit не передають.
        if (deps.rateLimit && !(await deps.rateLimit(req, res))) return;
        let lang = requestLang(req);
        try {
            const body = req.body || {};
            const action = String(body.action || '');

            // Invite screen before sign-in: needs only the signed link.
            if (req.method === 'POST' && action === 'invite_info') {
                return res.status(200).json(await service.inviteInfo(body));
            }

            const actor = await service.requireUser(req, {
                allowDisabled: req.method === 'POST' && INVITEE_ACTIONS.has(action)
            });
            actor.req = req;
            lang = requestLang(req, actor.user);

            if (req.method === 'GET') {
                return res.status(200).json(await service.listTeam(actor));
            }
            if (req.method !== 'POST') {
                return res.status(405).json({ error: 'Method Not Allowed' });
            }

            let result;
            if (action === 'invite') result = await service.inviteMember(actor, body);
            else if (action === 'accept') result = await service.acceptInvite(actor, body);
            else if (action === 'decline') result = await service.declineInvite(actor, body);
            else if (action === 'my_invites') result = await service.myInvites(actor);
            else if (action === 'change_role') result = await service.changeRole(actor, body);
            else if (action === 'disable') result = await service.disableMember(actor, body);
            else if (action === 'enable') result = await service.enableMember(actor, body);
            else if (action === 'revoke') result = await service.revokeInvite(actor, body);
            else if (action === 'resend') result = await service.resendInvite(actor, body);
            else if (action === 'set_work_mode') result = await service.setWorkMode(actor, body);
            else if (action === 'set_logists_see_all') result = await service.setVisibility(actor, body);
            else if (action === 'set_permissions') result = await service.setPermissions(actor, body);
            else if (action === 'notifications') result = await service.listNotifications(actor, body);
            else if (action === 'notifications_read') result = await service.markNotificationsRead(actor, body);
            else if (action === 'calc_submit') result = await service.submitCalc(actor, body);
            else if (action === 'calc_decide') result = await service.decideCalc(actor, body);
            else if (action === 'calc_complete') result = await service.completeCalc(actor, body);
            else if (action === 'calc_cancel') result = await service.cancelCalc(actor, body);
            else if (action === 'set_approval_mode') result = await service.setApprovalMode(actor, body);
            else if (action === 'calc_update') result = await service.updateCalc(actor, body);
            else if (action === 'calc_delete') result = await service.deleteCalc(actor, body);
            else throw new HttpError(400, 'UNKNOWN_ACTION', 'Невідома дія.', { key: 'srv.err.team.unknown_action' }); // srv.err.report.bad_action

            return res.status(200).json(result);
        } catch (error) {
            const status = error instanceof HttpError ? error.status : 500;
            const code = error instanceof HttpError ? error.code : 'TEAM_API_ERROR';
            if (status >= 500) console.error('team api:', error);
            return res.status(status).json({
                code,
                error: error instanceof HttpError ? localizeError(lang, error) : serverT(lang, 'srv.err.team.action_failed', 'Не вдалося виконати дію з командою.')
            });
        }
    };
}

export default createTeamHandler({
    supabase: createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY),
    fetch: (...args) => fetch(...args),
    env: process.env,
    rateLimit: (req, res) => enforceRateLimit(req, res, 'team')
});
