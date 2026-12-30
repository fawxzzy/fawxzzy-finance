import '../styles/boot.css';
import { APP_LOGO_SRC, APP_LOGO_SRCSET } from './appLogo';

/**
 * The branded loading state: icon v2 with a soft lime glow. The srcSet (src/ui/appLogo.ts) offers the precached 288
 * rendition so the 96 css px logo is never upscaled on a dpr 3 phone and still shows offline. `screen` fills the content area (route fallbacks),
 * `inline` is the compact form for a screen that is waiting for its data. Reuse this for any "Loading" placeholder.
 * The accessible name is always "Loading"; `text` is optional visible copy.
 */
export function BootScreen({ variant = 'screen', text }: { variant?: 'screen' | 'inline'; text?: string }) {
  return (
    <div role="status" aria-label="Loading" className={`boot-screen boot-screen--${variant}`}>
      <div className="boot-screen-mark">
        <img className="boot-screen-logo" src={APP_LOGO_SRC} srcSet={APP_LOGO_SRCSET} alt="" width={192} height={192} decoding="async" />
      </div>
      {text ? <p className="boot-screen-text">{text}</p> : null}
    </div>
  );
}
