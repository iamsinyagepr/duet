import '../../../styles/skeleton.css';

/**
 * The loading animation: three yellow balls bouncing in a wave
 * (styles/skeleton.css). Decoration only — whatever is waiting announces
 * itself (Loading's role="status").
 */
export function Loader({ small = false }: { small?: boolean }) {
  return (
    <span className={`loader ${small ? 'is-small' : ''}`} aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <span key={i} className="loader-slot" style={{ '--i': i } as React.CSSProperties}>
          <span className="loader-ball" />
          <span className="loader-shadow" />
        </span>
      ))}
    </span>
  );
}
