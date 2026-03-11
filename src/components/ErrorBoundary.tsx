import { Component, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { AlertTriangle, RefreshCw, Database } from 'lucide-react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('ErrorBoundary:', error, errorInfo);
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: undefined });
    // Recargar para reintentar las peticiones
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }
      return (
        <div className="min-h-screen flex items-center justify-center bg-background p-6">
          <div className="max-w-md w-full text-center space-y-6">
            <div className="flex justify-center">
              <div className="p-4 rounded-full bg-destructive/10">
                <AlertTriangle className="h-12 w-12 text-destructive" />
              </div>
            </div>
            <div>
              <h1 className="text-xl font-semibold text-foreground mb-2">
                Se perdió la conexión
              </h1>
              <p className="text-muted-foreground text-sm">
                El dashboard no pudo cargar los datos. Comprueba que el backend esté
                en ejecución y que la red sea estable.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Button onClick={this.handleRetry} variant="default" className="gap-2">
                <RefreshCw className="h-4 w-4" />
                Reintentar
              </Button>
              <Button
                onClick={() => {
                  sessionStorage.setItem('useMockData', 'true');
                  window.location.reload();
                }}
                variant="outline"
                className="gap-2"
              >
                <Database className="h-4 w-4" />
                Usar datos de ejemplo
              </Button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
