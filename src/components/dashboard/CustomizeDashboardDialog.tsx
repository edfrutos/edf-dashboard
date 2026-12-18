import { ArrowDown, ArrowUp, Eye, EyeOff, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import {
  SIZE_LABELS,
  WIDGETS,
  isDefaultLayout,
  moveWidget,
  setSize,
  setVisible,
  type DashboardLayout,
  type WidgetSize,
} from '@/lib/dashboardLayout';

interface CustomizeDashboardDialogProps {
  layout: DashboardLayout;
  onChange: (layout: DashboardLayout) => void;
  onReset: () => void;
}

/** Mostrar, ocultar, ordenar y cambiar el ancho de los widgets del panel. Los cambios se ven al momento. */
export function CustomizeDashboardDialog({ layout, onChange, onReset }: CustomizeDashboardDialogProps) {
  const last = layout.widgets.length - 1;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <SlidersHorizontal className="h-4 w-4" />
          Personalizar
        </Button>
      </DialogTrigger>
      <DialogContent className="bg-card border-border sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Personalizar el panel</DialogTitle>
          <DialogDescription>
            Elige qué se ve, en qué orden y con qué ancho (en pantallas grandes). Se guarda en este navegador.
          </DialogDescription>
        </DialogHeader>

        <ol className="min-w-0 divide-y divide-border rounded-md border border-border" aria-label="Widgets del panel">
          {layout.widgets.map((w, i) => {
            const def = WIDGETS[w.id];
            return (
              <li key={w.id} className={cn('flex items-center gap-3 px-3 py-2.5', !w.visible && 'opacity-60')}>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 shrink-0"
                  aria-pressed={w.visible}
                  aria-label={w.visible ? `Ocultar ${def.title}` : `Mostrar ${def.title}`}
                  title={w.visible ? 'Ocultar' : 'Mostrar'}
                  onClick={() => onChange(setVisible(layout, w.id, !w.visible))}
                >
                  {w.visible ? <Eye className="h-4 w-4 text-primary" /> : <EyeOff className="h-4 w-4" />}
                </Button>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-foreground">{def.title}</p>
                  <p className="truncate text-xs text-muted-foreground">{def.description}</p>
                </div>
                {def.sizes.length > 1 ? (
                  <Select value={w.size} onValueChange={(v) => onChange(setSize(layout, w.id, v as WidgetSize))}>
                    <SelectTrigger className="hidden h-8 w-32 shrink-0 bg-secondary text-xs sm:flex" aria-label={`Ancho de ${def.title}`}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {def.sizes.map((s) => (
                        <SelectItem key={s} value={s}>
                          {SIZE_LABELS[s]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <span className="hidden w-32 shrink-0 px-3 text-xs text-muted-foreground sm:inline">{SIZE_LABELS[w.size]}</span>
                )}
                <div className="flex shrink-0">
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Subir ${def.title}`}
                    disabled={i === 0}
                    onClick={() => onChange(moveWidget(layout, w.id, -1))}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    aria-label={`Bajar ${def.title}`}
                    disabled={i === last}
                    onClick={() => onChange(moveWidget(layout, w.id, 1))}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>

        <DialogFooter className="gap-2 sm:justify-between">
          <Button variant="ghost" className="gap-1.5" onClick={onReset} disabled={isDefaultLayout(layout)}>
            <RotateCcw className="h-4 w-4" />
            Restablecer
          </Button>
          <DialogClose asChild>
            <Button>Listo</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
