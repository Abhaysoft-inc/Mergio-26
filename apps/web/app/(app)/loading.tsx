export default function AppLoading() {
  return (
    <div className="animate-pulse" aria-busy="true" aria-label="Loading">
      <div className="mb-7 h-10 w-64 rounded-lg bg-(color:--ice-faint)" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <div key={key} className="panel h-28" />
        ))}
      </div>
      <div className="panel mt-4 h-72" />
    </div>
  );
}
