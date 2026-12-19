import { AlertTriangle, BellRing, CheckCircle2, Loader2, Mail, Send, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAlertsStatus, useForceMockData, useSendTestAlert } from '@/api/queries';
import type { AlertChannelName, AlertSendResult } from '@/types/domain';
import { cn } from '@/lib/utils';

const CHANNEL_LABEL: Record<AlertChannelName, string> = { telegram: 'Telegram', email: 'Correo' };

const formatDateTime = (t: number) =>
  new Date(t).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function describeResults(results: AlertSendResult[]) {
  return results
    .map((r) => `${CHANNEL_LABEL[r.channel] ?? r.channel}: ${r.ok ? 'enviado' : `falló (${r.error})`}`)
    .join(' · ');
}

const ChannelIcon = ({ name }: { name: AlertChannelName }) =>
  name === 'email' ? <Mail className="h-4 w-4 text-primary" /> : <Send className="h-4 w-4 text-primary" />;

/** Estado de los avisos por correo y Telegram (configurados en el .env del servidor) y envío de una prueba */
export function AlertsCard() {
  const forceMock = useForceMockData();
  const { data, isLoading, isError } = useAlertsStatus();
  const sendTest = useSendTestAlert();

  const onTest = () =>
    sendTest.mutate(undefined, {
      onSuccess: ({ results }) => {
        const failed = results.filter((r) => !r.ok);
        if (failed.length === 0) toast.success('Mensaje de prueba enviado', { description: describeResults(results) });
        else toast.error('Algún canal ha fallado', { description: describeResults(results) });
      },
      onError: (err) => toast.error('No se pudo enviar la prueba', { description: err.message }),
    });

  return (
    <Card className="bg-card border-border">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-base">
          <span className="flex items-center gap-2">
            <BellRing className="h-4 w-4 text-primary" />
            Avisos por correo y Telegram
          </span>
          {data?.enabled && (
            <Button variant="outline" size="sm" className="gap-2" onClick={onTest} disabled={sendTest.isPending}>
              {sendTest.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Enviar mensaje de prueba
            </Button>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {forceMock ? (
          <p className="text-muted-foreground">No disponible con datos de ejemplo.</p>
        ) : isLoading ? (
          <div className="flex justify-center py-6">
            <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
          </div>
        ) : isError || !data ? (
          <p className="text-destructive">No se pudo consultar el estado de los avisos.</p>
        ) : !data.enabled ? (
          <div className="space-y-2 text-muted-foreground">
            <p>
              Desactivados. El servidor puede avisarte aunque nadie tenga el panel abierto: servicios detenidos, disco o RAM
              altos, certificados SSL a punto de vencer y Plesk sin responder.
            </p>
            <p>
              Para activarlos, añade al <code className="text-foreground">.env</code> del servidor{' '}
              <code className="text-foreground">TELEGRAM_BOT_TOKEN</code> y{' '}
              <code className="text-foreground">TELEGRAM_CHAT_ID</code>, o{' '}
              <code className="text-foreground">ALERT_EMAIL_TO</code>, y reinicia el panel. Guía paso a paso en{' '}
              <code className="text-foreground">docs/despliegue.md</code>.
            </p>
          </div>
        ) : (
          <>
            <ul className="flex flex-wrap gap-2" aria-label="Canales de aviso">
              {data.channels.map((c) => (
                <li key={c.name} className="flex items-center gap-2 rounded-md border border-border bg-secondary/40 px-3 py-1.5">
                  <ChannelIcon name={c.name} />
                  <span className="font-medium text-foreground">{CHANNEL_LABEL[c.name] ?? c.name}</span>
                  <span className="text-muted-foreground">{c.target}</span>
                </li>
              ))}
            </ul>

            <p className="text-muted-foreground">
              {data.serverChecks
                ? `Avisa de servicios detenidos, disco ≥ ${data.settings.diskPercent} %, RAM ≥ ${data.settings.ramPercent} %, Plesk sin responder 15 min y `
                : 'Sin PLESK_USER/PLESK_PASSWORD no hay datos del servidor: solo avisa de '}
              certificados SSL vencidos, no confiables o que vencen en ≤ {data.settings.sslDays} días. También cuando se
              resuelven
              {data.settings.remindHours > 0 ? `, y lo que siga pendiente se recuerda cada ${data.settings.remindHours} h.` : '.'}
            </p>

            <div>
              <h3 className="mb-2 font-medium text-foreground">Avisos activos</h3>
              {data.active.length === 0 ? (
                <p className="flex items-center gap-2 text-muted-foreground">
                  <CheckCircle2 className="h-4 w-4 text-success" />
                  Nada pendiente.
                </p>
              ) : (
                <ul className="space-y-1.5" aria-label="Avisos activos">
                  {data.active.map((a) => (
                    <li key={a.key} className="flex items-start gap-2">
                      <AlertTriangle
                        className={cn('mt-0.5 h-4 w-4 shrink-0', a.severity === 'critical' ? 'text-destructive' : 'text-warning')}
                      />
                      <span>
                        <span className="text-foreground">{a.title}</span>
                        {a.detail && <span className="text-muted-foreground"> — {a.detail}</span>}
                        <span className="block text-xs text-muted-foreground">
                          Desde el {formatDateTime(a.since)}
                          {!a.notified && ' · pendiente de confirmar o de enviar'}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {data.lastSent && (
              <p className={cn('flex items-start gap-2 text-xs', data.lastSent.results.some((r) => !r.ok) ? 'text-warning' : 'text-muted-foreground')}>
                {data.lastSent.results.some((r) => !r.ok) ? (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                )}
                <span>
                  Último aviso: {formatDateTime(data.lastSent.at)} · {describeResults(data.lastSent.results)}
                </span>
              </p>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
