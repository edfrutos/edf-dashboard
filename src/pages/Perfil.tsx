import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { User, Mail, Shield, Building2, Loader2 } from 'lucide-react';
import { useUser } from '@/api/queries';

export default function Perfil() {
  const { data: user, isLoading, error } = useUser();

  if (isLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center py-16">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      </DashboardLayout>
    );
  }

  if (error || !user) {
    return (
      <DashboardLayout>
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          No se pudo cargar el perfil. Verifica la conexión a Plesk y que PLESK_USER esté configurado en .env
        </div>
      </DashboardLayout>
    );
  }

  const roleLabel =
    user.type === 'admin' || user.type === 'administrator'
      ? 'Administrador del servidor'
      : user.type === 'reseller'
        ? 'Revendedor'
        : 'Cliente';

  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Mi Cuenta</h1>
          <p className="text-muted-foreground">
            Información de tu perfil de administrador
          </p>
        </div>

        <Card className="bg-card border-border">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <User className="h-5 w-5 text-primary" />
              Perfil
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-3 text-sm">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-muted-foreground">Usuario:</span>
              <span className="font-medium">{user.login}</span>
            </div>
            <div className="flex items-center gap-3 text-sm">
              <User className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-muted-foreground">Nombre:</span>
              <span className="font-medium">{user.name}</span>
            </div>
            {user.email && (
              <div className="flex items-center gap-3 text-sm">
                <Mail className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">Email:</span>
                <a
                  href={`mailto:${user.email}`}
                  className="font-medium text-primary hover:underline"
                >
                  {user.email}
                </a>
              </div>
            )}
            {user.company && (
              <div className="flex items-center gap-3 text-sm">
                <Building2 className="h-4 w-4 text-muted-foreground shrink-0" />
                <span className="text-muted-foreground">Empresa:</span>
                <span className="font-medium">{user.company}</span>
              </div>
            )}
            <div className="flex items-center gap-3 text-sm">
              <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
              <span className="text-muted-foreground">Rol:</span>
              <span className="font-medium">{roleLabel}</span>
            </div>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
