// Точка входу, яку збірка інжектить у копію index.html сайту (scripts/site-html.mjs). Логіка — у bridge.js.
import './kp-site-rem.css';
import './crm.css';
import './cabinet-slot.css';
import './kp-shell.css';
import './kp-registry.css';
import './kp-win-scope.css';
import './kp-windows.css';
import './kp-calc.css';
import './kp-dashboard.css';
import './kp-report.css';
import './kp-mobile.css';
import { startBridge } from './bridge.js';
import { watchCalcMap } from './kp-calc.js';

startBridge();
watchCalcMap();
