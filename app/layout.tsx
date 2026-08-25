export const metadata = {
  title: "Couch GM — ESPN Fantasy MCP",
  description: "Remote MCP server for a private ESPN Fantasy Football league",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
