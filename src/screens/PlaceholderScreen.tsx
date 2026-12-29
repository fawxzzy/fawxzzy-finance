import { Link } from '../shell/router';

/** Stands in for a screen that arrives in a later lane. The shell, route and nav slot are already wired. */
export function PlaceholderScreen({ title, text }: { title: string; text: string }) {
  return (
    <div className="placeholder">
      <h2 className="group-title">{title}</h2>
      <p>{text}</p>
      <Link to="/" className="btn">
        Back to the Cycle
      </Link>
    </div>
  );
}
