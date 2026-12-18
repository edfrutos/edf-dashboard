import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { lazy, Suspense } from "react";
import { UpdatePrompt } from "@/components/pwa/UpdatePrompt";

// Cada página va en su propio chunk: el bundle inicial solo carga la ruta visitada.
const Index = lazy(() => import("./pages/Index"));
const Dominios = lazy(() => import("./pages/Dominios"));
const SSL = lazy(() => import("./pages/SSL"));
const Servidor = lazy(() => import("./pages/Servidor"));
const Configuracion = lazy(() => import("./pages/Configuracion"));
const Perfil = lazy(() => import("./pages/Perfil"));
const Ayuda = lazy(() => import("./pages/Ayuda"));
const NotFound = lazy(() => import("./pages/NotFound"));

const PageFallback = () => (
  <div className="flex min-h-screen items-center justify-center bg-background text-muted-foreground" role="status">
    Cargando…
  </div>
);

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 2,
      retryDelay: 1000,
      refetchOnWindowFocus: false,
    },
  },
});

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <UpdatePrompt />
        <BrowserRouter>
          <Suspense fallback={<PageFallback />}>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/dominios" element={<Dominios />} />
              <Route path="/ssl" element={<SSL />} />
              <Route path="/servidor" element={<Servidor />} />
              <Route path="/configuracion" element={<Configuracion />} />
              <Route path="/perfil" element={<Perfil />} />
              <Route path="/ayuda" element={<Ayuda />} />
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
