import './globals.css';
export const metadata = {
  title: 'Aryam · Music school',
  description: 'Live music lessons and independent practice',
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
