import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { Menu } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { SidebarContent } from './Sidebar';

/** Menú lateral en pantallas estrechas: un botón en la cabecera lo abre por encima de la página */
export function MobileNav() {
  const { key } = useLocation();
  // Se recuerda en qué entrada del historial se abrió: cualquier navegación (enlace o atrás) lo cierra
  const [openAt, setOpenAt] = useState<string | null>(null);

  // Al ensanchar la ventana o girar la tableta aparece la barra fija: el panel sobra
  useEffect(() => {
    const wide = window.matchMedia('(min-width: 64rem)');
    const onChange = () => wide.matches && setOpenAt(null);
    wide.addEventListener('change', onChange);
    return () => wide.removeEventListener('change', onChange);
  }, []);

  return (
    <Dialog open={openAt === key} onOpenChange={(open) => setOpenAt(open ? key : null)}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="icon" className="shrink-0 text-muted-foreground hover:text-foreground lg:hidden" aria-label="Abrir menú">
          <Menu className="h-5 w-5" />
        </Button>
      </DialogTrigger>
      <DialogContent
        aria-describedby={undefined}
        className="left-0 top-0 block h-dvh w-72 max-w-[85vw] translate-x-0 translate-y-0 border-y-0 border-l-0 border-sidebar-border bg-sidebar p-0 data-[state=closed]:slide-out-to-left data-[state=closed]:slide-out-to-top-0 data-[state=closed]:zoom-out-100 data-[state=open]:slide-in-from-left data-[state=open]:slide-in-from-top-0 data-[state=open]:zoom-in-100 sm:rounded-none"
      >
        <DialogTitle className="sr-only">Menú</DialogTitle>
        <SidebarContent />
      </DialogContent>
    </Dialog>
  );
}
