import { DashboardLayout } from '@/components/layout/DashboardLayout';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { ExternalLink, Book, HelpCircle, FileText } from 'lucide-react';

const links = [
  {
    title: 'Documentación Plesk',
    url: 'https://docs.plesk.com',
    description: 'Guías oficiales, referencias de API y solución de problemas',
    icon: Book,
  },
  {
    title: 'Centro de ayuda Plesk',
    url: 'https://www.plesk.com/help-center/',
    description: 'Artículos, tutoriales y soporte',
    icon: HelpCircle,
  },
  {
    title: 'API REST Plesk',
    url: 'https://docs.plesk.com/en-US/obsidian/api-rpc/about-rest-api.79359',
    description: 'Documentación de la API REST v2',
    icon: FileText,
  },
];

export default function Ayuda() {
  return (
    <DashboardLayout>
      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Ayuda</h1>
          <p className="text-muted-foreground">
            Recursos y documentación para administrar tu servidor Plesk
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {links.map(({ title, url, description, icon: Icon }) => (
            <Card key={url} className="bg-card border-border hover:border-primary/50 transition-colors">
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center gap-2 text-base">
                  <Icon className="h-4 w-4 text-primary" />
                  {title}
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">{description}</p>
                <Button variant="outline" size="sm" asChild className="w-fit">
                  <a href={url} target="_blank" rel="noopener noreferrer" className="gap-2">
                    <ExternalLink className="h-4 w-4" />
                    Abrir
                  </a>
                </Button>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </DashboardLayout>
  );
}
