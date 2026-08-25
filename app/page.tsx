export default function Home() {
  return (
    <main style={{ fontFamily: "ui-monospace, monospace", padding: 40, lineHeight: 1.6 }}>
      <h1>🏈 Couch GM</h1>
      <p>ESPN Fantasy Football MCP server.</p>
      <p>
        MCP endpoint: <code>/api/mcp</code> (streamable HTTP, bearer auth required).
      </p>
    </main>
  );
}
