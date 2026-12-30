import '../styles/boot.css';

/**
 * The branded loading state: icon v2 with a soft lime glow. The srcSet offers the 384 rendition so the 96 css px
 * logo is never upscaled on a dpr 3 phone (icon-192 alone would be stretched to 288 px). `screen` fills the content area (route fallbacks),
 * `inline` is the compact form for a screen that is waiting for its data. Reuse this for any "Loading" placeholder.
 * The accessible name is always "Loading"; `text` is optional visible copy.
 */
export function BootScreen({ variant = 'screen', text }: { variant?: 'screen' | 'inline'; text?: string }) {
  return (
    <div role="status" aria-label="Loading" className={`boot-screen boot-screen--${variant}`}>
      <div className="boot-screen-mark">
        <img className="boot-screen-logo" src="/icon-192.png" srcSet="/icon-192.png 2x, /icon-384.png 4x" alt="" width={192} height={192} decoding="async" />
      </div>
      {text ? <p className="boot-screen-text">{text}</p> : null}
    </div>
  );
}
