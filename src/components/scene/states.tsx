export function SceneLoading({ label }: { label: string }) {
  return (
    <div className="grid h-full min-h-88 place-items-center md:min-h-[inherit]" role="status">
      <span className="sr-only">{label}</span>
      <span aria-hidden className="grid w-3/5 max-w-2xl gap-3">
        {[62, 84, 48, 73, 90, 55].map((width) => (
          <span key={width} className="skeleton h-3" style={{ width: `${width}%` }} />
        ))}
      </span>
    </div>
  );
}

export function LoadFailed({ retry }: { retry: () => void }) {
  return (
    <div className="grid h-full min-h-88 place-content-center justify-items-center gap-4 px-6 text-center" role="alert">
      <p>Market data didn&apos;t load. Check your connection, then try again.</p>
      <button type="button" onClick={retry} className="h-11 rounded-control bg-accent px-5 font-medium text-accent-ink">
        Try again
      </button>
    </div>
  );
}
