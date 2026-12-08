import { useEffect, useId, useRef, useState } from "react";

function SaveConfirmation({ message, onAnswer }: { message: string; onAnswer: (answer: boolean) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);

  return <dialog ref={dialog} aria-labelledby={id} aria-describedby={`${id}-message`}
    className="admin-surface m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl p-5 text-[var(--admin-ink)] shadow-xl backdrop:bg-slate-950/50"
    onCancel={event => { event.preventDefault(); onAnswer(false); }}>
    <h3 id={id} className="font-bold">Confirm changes</h3>
    <p id={`${id}-message`} className="mt-2 text-sm leading-6">{message}</p>
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <button type="button" className="admin-control" autoFocus onClick={() => onAnswer(false)}>Cancel</button>
      <button type="button" className="admin-control admin-primary" onClick={() => onAnswer(true)}>Confirm</button>
    </div>
  </dialog>;
}

export function useSaveConfirmation() {
  const [message, setMessage] = useState("");
  const resolveAnswer = useRef<((answer: boolean) => void) | null>(null);
  useEffect(() => () => { resolveAnswer.current?.(false); resolveAnswer.current = null; }, []);

  function ask(message: string) {
    if (resolveAnswer.current) return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      resolveAnswer.current = resolve;
      setMessage(message);
    });
  }

  const confirmation = message && <SaveConfirmation message={message} onAnswer={answer => {
    const resolve = resolveAnswer.current;
    resolveAnswer.current = null;
    setMessage("");
    resolve?.(answer);
  }} />;
  return { ask, confirmation };
}
