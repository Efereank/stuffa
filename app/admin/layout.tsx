export const dynamic = 'force-dynamic';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // El control de acceso y el header se delegan a las páginas hijas,
  // porque /admin/login NO debe tener el AdminHeader.
  return <>{children}</>;
}