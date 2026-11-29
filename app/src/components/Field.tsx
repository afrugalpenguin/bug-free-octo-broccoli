// A form field whose label names the field and nothing else. The hint is
// tied on with aria-describedby, so a screen reader reads "Delivery day"
// and then the hint, not the label, every option and the hint run together.
export function Field({ id, label, hint, children }: {
  id: string; label: string; hint?: string; children: (props: { id: string; 'aria-describedby'?: string }) => React.ReactNode;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-describedby': hintId })}
      {hint && <span className="hint" id={hintId}>{hint}</span>}
    </div>
  );
}
