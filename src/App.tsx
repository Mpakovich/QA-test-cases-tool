function App() {
  const canvasVersion = "2026-06-27-24";
  const canvasPath = `${import.meta.env.BASE_URL}qa-module-canvas.html?v=${canvasVersion}`;

  return (
    <main className="app-shell">
      <iframe
        className="module-frame"
        src={canvasPath}
        title="QA Module Canvas"
      />
    </main>
  );
}

export default App;
