import { tr } from './i18n';
import terms from '../LICENSE?raw';
import priorNotice from '../notices/OpenVault-alpha.4.txt?raw';

export function LicenseReader() {
  return (
    <div className="license-reader">
      <p>{tr('Free for your own CS2 inventory. You can inspect the code and propose fixes. Reusing covered material in another project or business requires written permission.')}</p>
      <pre tabIndex={0} aria-label={tr('Source available license')}>{terms}</pre>
      <details>
        <summary>{tr('Notice for earlier OpenVault components')}</summary>
        <p>{tr('This notice applies only to previously released material through v0.1.0-alpha.4.')}</p>
        <pre tabIndex={0} aria-label={tr('Earlier component notice')}>{priorNotice}</pre>
      </details>
    </div>
  );
}
