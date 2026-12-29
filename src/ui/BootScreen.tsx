import '../styles/boot.css';

/**
 * The branded loading state: the logo with a soft mint glow. `screen` fills the content area (route fallbacks),
 * `inline` is the compact form for a screen that is waiting for its data. Reuse this for any "Loading" placeholder.
 * The accessible name is always "Loading"; `text` is optional visible copy.
 */
export function BootScreen({ variant = 'screen', text }: { variant?: 'screen' | 'inline'; text?: string }) {
  return (
    <div role="status" aria-label="Loading" className={`boot-screen boot-screen--${variant}`}>
      <div className="boot-screen-mark">
        <img className="boot-screen-logo" src="/icon-192.png" alt="" width={192} height={192} decoding="async" />
      </div>
      {text ? <p className="boot-screen-text">{text}</p> : null}
    </div>
  );
}
