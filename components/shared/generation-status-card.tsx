type GenerationStatusCardProps = {
  message: string | null;
};

export function GenerationStatusCard({ message }: GenerationStatusCardProps) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(env(safe-area-inset-bottom)+5rem)] lg:bottom-[calc(env(safe-area-inset-bottom)+1.25rem)] z-[55] mx-auto max-w-sm sm:inset-x-auto sm:right-6 sm:mx-0 sm:w-96 print:hidden"
    >
      {message ? (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-200 bg-white p-4 text-emerald-950 shadow-lg">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-50">
            <span className="size-5 rounded-full border-2 border-emerald-200 border-t-emerald-700 motion-safe:animate-spin" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-bold">{message}</p>
            <p className="mt-1 text-xs text-zinc-600">Keep this page open while KSI works.</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
