export function Confirm({ onConfirm, onKeep }: { onConfirm(): void; onKeep(): void }) {
  return (
    <span className="confirm">
      <button type="button" className="outlined" autoFocus onClick={onConfirm}>
        Remover mesmo
      </button>
      <button type="button" className="outlined plain" onClick={onKeep}>
        Manter
      </button>
    </span>
  );
}
