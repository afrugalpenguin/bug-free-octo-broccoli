'use client';

// A submit button that asks first. With JS off it just submits, which is
// the lesser evil next to a button that does nothing.
export function ConfirmButton({ message, className, children }: { message: string; className?: string; children: React.ReactNode }) {
  return (
    <button className={className} onClick={e => { if (!window.confirm(message)) e.preventDefault(); }}>
      {children}
    </button>
  );
}
