// The little gold burst that marks a curio's Power (lib/curioPower.ts) on
// cards, mini cards and the team total.
export default function PowerIcon({ className = 'w-3 h-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`flex-shrink-0 ${className}`} aria-hidden>
      <path
        d="M8 0.8 L9.9 5.3 L14.8 4.6 L11.6 8.3 L14.6 12.2 L9.8 11.3 L8 15.2 L6.2 11.3 L1.4 12.2 L4.4 8.3 L1.2 4.6 L6.1 5.3 Z"
        fill="#f5c542"
        stroke="#4a2f18"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M8 4.6 L9 7.3 L11.6 7.6 L9.6 9.2 L10.2 11.6 L8 10.3 L5.8 11.6 L6.4 9.2 L4.4 7.6 L7 7.3 Z" fill="#fff4c2" />
    </svg>
  );
}
