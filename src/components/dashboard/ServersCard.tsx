import { useState } from 'react';
import { AlertTriangle, Eye, Loader2, Pencil, Plus, Server, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useDeleteServer, useForceMockData, useSaveServer, useServerId, useServers } from '@/api/queries';
import { ApiError } from '@/api/client';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { selectServer } from '@/lib/selectedServer';
import type { PleskServer, PleskServerInput } from '@/types/domain';

const toInput = (s: PleskServer | null): PleskServerInput => ({
  name: s?.name ?? '',
  url: s?.url ?? '',
  apiKey: '',
  user: s?.user ?? '',
  password: '',
  insecureTls: s?.insecureTls ?? false,
  expectedStopped: s?.expectedStopped.join(', ') ?? '',
  expectedInactive: s?.expectedInactive.join(', ') ?? '',
});

type TextField = Exclude<keyof PleskServerInput, 'insecureTls' | 'force'>;

function ServerForm({ server, onClose }: { server: PleskServer | null; onClose: () => void }) {
  const [form, setForm] = useState(() => toInput(server));
  const save = useSaveServer();
  // 422: los datos son válidos pero la prueba de conexión ha fallado
  const canForce = save.error instanceof ApiError && save.error.status === 422;

  const submit = (force: boolean) =>
    save.mutate(
      { id: server?.id ?? null, input: { ...form, force } },
      {
        onSuccess: ({ server: saved }) => {
          toast.success(server ? 'Servidor actualizado' : `«${saved.name}» añadido`, {
            action: { label: 'Ver', onClick: () => selectServer(saved.id) },
          });
          onClose();
        },
      },
    );

  const field = (name: TextField, label: string, props: React.ComponentProps<typeof Input> = {}, hint?: string) => (
    <div className="space-y-1.5">
      <label htmlFor={`server-${name}`} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <Input
        id={`server-${name}`}
        value={form[name]}
        onChange={(e) => {
          setForm({ ...form, [name]: e.target.value });
          save.reset();
        }}
        aria-describedby={hint ? `server-${name}-hint` : undefined}
        autoComplete="off"
        spellCheck={false}
        {...props}
      />
      {hint && (
        <p id={`server-${name}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
  const keep = server ? 'Déjala vacía para conservar la guardada.' : undefined;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(false);
      }}
      className="min-w-0 space-y-4"
    >
      {field('name', 'Nombre', { required: true, maxLength: 60, placeholder: 'Servidor de clientes' })}
      {field('url', 'Dirección de Plesk', { required: true, inputMode: 'url', placeholder: 'https://servidor.ejemplo.es:8443' })}
      {field('apiKey', 'API key', { type: 'password', required: !server, autoComplete: 'new-password' }, keep ?? 'Se crea en ese servidor, como root: plesk bin secret_key --create -description "EDF Dashboard"')}
      <div className="grid gap-4 sm:grid-cols-2">
        {field('user', 'Usuario administrador', { placeholder: 'admin' })}
        {field('password', 'Contraseña', { type: 'password', autoComplete: 'new-password' }, server?.user ? keep : undefined)}
      </div>
      <p className="text-xs text-muted-foreground">
        El usuario y la contraseña son opcionales. Sin ellos verás los dominios, pero no la CPU, la RAM, el disco, los servicios ni la actividad.
      </p>
      <details className="text-sm" open={form.insecureTls || !!form.expectedStopped || !!form.expectedInactive || undefined}>
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Opciones avanzadas</summary>
        <div className="mt-3 space-y-4">
          <label className="flex items-start gap-2">
            <input
              type="checkbox"
              className="mt-0.5 h-4 w-4 accent-primary"
              checked={form.insecureTls}
              onChange={(e) => {
                setForm({ ...form, insecureTls: e.target.checked });
                save.reset();
              }}
            />
            <span>
              Aceptar certificado autofirmado
              <span className="block text-xs text-muted-foreground">
                Menos seguro: alguien en medio de la conexión podría hacerse pasar por el servidor y quedarse con las credenciales.
              </span>
            </span>
          </label>
          {field('expectedStopped', 'Servicios detenidos a propósito', { placeholder: 'fail2ban, plesk-php83-fpm' }, 'Ids separados por comas. No generan avisos.')}
          {field('expectedInactive', 'Dominios inactivos a propósito', { placeholder: 'antiguo.es' }, 'Separados por comas. Incluye sus subdominios.')}
        </div>
      </details>

      {save.isError && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
          <span className="min-w-0 break-words">{save.error.message}</span>
        </div>
      )}
      <DialogFooter className="gap-2 sm:gap-0">
        {canForce && (
          <Button type="button" variant="ghost" onClick={() => submit(true)} disabled={save.isPending}>
            Guardar de todos modos
          </Button>
        )}
        <Button type="submit" disabled={save.isPending} className="gap-2">
          {save.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          {save.isPending ? 'Probando la conexión…' : 'Probar y guardar'}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Servidores Plesk del panel: ver, añadir, editar y quitar */
export function ServersCard() {
  const forceMock = useForceMockData();
  const { data: servers, isLoading, isError } = useServers();
  const serverId = useServerId();
  const remove = useDeleteServer();
  // undefined = cerrado; null = servidor nuevo
  const [editing, setEditing] = useState<PleskServer | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<PleskServer | null>(null);

  const onDelete = () => {
    if (!deleting) return;
    remove.mutate(deleting.id, {
      onSuccess: () => {
        toast.success(`«${deleting.name}» quitado del panel`);
        setDeleting(null);
      },
      onError: (err) => toast.error('No se pudo quitar el servidor', { description: err.message }),
    });
  };

  return (
    <Card className="border-border bg-card">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
          <span className="flex items-center gap-2">
            <Server className="h-4 w-4 text-primary" />
            Servidores
          </span>
          {!forceMock && servers && (
            <Button size="sm" className="gap-2" onClick={() => setEditing(null)}>
              <Plus className="h-4 w-4" />
              Añadir servidor
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="text-sm">
        {forceMock ? (
          <p className="text-muted-foreground">No disponible con datos de ejemplo.</p>
        ) : isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : isError || !servers ? (
          <p className="text-destructive">No se pudo consultar la lista de servidores.</p>
        ) : (
          <ul className="divide-y divide-border" aria-label="Servidores">
            {servers.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-medium text-foreground">{s.name}</p>
                  <p className="truncate font-mono text-xs text-muted-foreground" title={s.url}>
                    {s.url || 'Sin configurar'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.primary ? 'Se configura en el .env del panel' : s.hasXmlApi ? 'Dominios, métricas y servicios' : 'Solo dominios (sin usuario y contraseña)'}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  {s.id === serverId ? (
                    <span className="px-3 text-xs font-medium text-primary">Viendo ahora</span>
                  ) : (
                    <Button variant="ghost" size="sm" className="gap-2" onClick={() => selectServer(s.id)} aria-label={`Ver ${s.name}`}>
                      <Eye className="h-4 w-4" />
                      Ver
                    </Button>
                  )}
                  {!s.primary && (
                    <>
                      <Button variant="ghost" size="icon" onClick={() => setEditing(s)} aria-label={`Editar ${s.name}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button variant="ghost" size="icon" onClick={() => setDeleting(s)} aria-label={`Quitar ${s.name}`}>
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      <Dialog open={editing !== undefined} onOpenChange={(open) => !open && setEditing(undefined)}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto border-border bg-card">
          <DialogHeader>
            <DialogTitle>{editing ? `Editar «${editing.name}»` : 'Añadir servidor'}</DialogTitle>
            <DialogDescription>
              Las credenciales se guardan en el servidor del panel y no vuelven a mostrarse. Antes de guardar se prueba la conexión.
            </DialogDescription>
          </DialogHeader>
          {editing !== undefined && <ServerForm key={editing?.id ?? 'nuevo'} server={editing} onClose={() => setEditing(undefined)} />}
        </DialogContent>
      </Dialog>

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent className="border-border bg-card">
          <DialogHeader>
            <DialogTitle>¿Quitar «{deleting?.name}»?</DialogTitle>
            <DialogDescription>
              Se borran del panel sus credenciales y su histórico de métricas, y deja de avisar de sus problemas. En Plesk no cambia nada.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button variant="ghost" onClick={() => setDeleting(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={onDelete} disabled={remove.isPending}>
              Quitar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
