function App() {
  const canvasVersion = "2026-06-27-24";

  return (
    <main className="app-shell">
      <iframe
        className="module-frame"
        src={`/qa-module-canvas.html?v=${canvasVersion}`}
        title="QA Module Canvas"
      />
    </main>
  );
}

export default App;
