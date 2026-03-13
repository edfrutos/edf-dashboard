# Auditoría de calidad web — EDF Dashboard

**Fecha:** Marzo 2026  
**Alcance:** Frontend React (accesibilidad, rendimiento, SEO, buenas prácticas)

---

## Correcciones aplicadas (alta prioridad)

<!-- markdownlint-disable MD060 -->
| #   | Problema                              | Estado                                         |
|:---:|--------------------------------|-------------------------------------------|
| 1   | Enlace "Saltar al contenido"          | Aplicado en `DashboardLayout.tsx`              |
| 2   | `lang="es"` en `<html>`               | Aplicado en `index.html`                       |
| 3   | `aria-label` en inputs de búsqueda    | Aplicado en `Header.tsx` y `Dominios.tsx`      |

---

## Resumen ejecutivo

| Categoría       | Issues | Críticos | Alta | Media | Baja |
|-----------------|--------|----------|------|-------|------|
| Accesibilidad   | 5      | 0        | 0 ✓  | 2     | 1    |
| Rendimiento     | 2      | 0        | 1    | 1     | 0    |
| SEO             | 2      | 0        | 0    | 1     | 1    |
| Buenas prácticas| 2      | 0        | 0    | 1     | 1    |

**Prioridad recomendada:** 1) Accesibilidad → 2) Rendimiento → 3) SEO

---

## Hallazgos detallados

### Alta prioridad

#### 1. [Accesibilidad] Falta enlace "Saltar al contenido"

**Archivo:** `src/components/layout/DashboardLayout.tsx`

**Impacto:** Usuarios de teclado y lectores de pantalla deben recorrer el sidebar completo en cada página.

**Solución:** Añadir un enlace de salto al inicio del layout:

```tsx
// Al inicio del return, antes del sidebar:
<a 
  href="#main-content" 
  className="sr-only focus:not-sr-only focus:absolute focus:top-4 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:bg-primary focus:text-primary-foreground focus:rounded-md"
>
  Saltar al contenido
</a>
// Y en main:
<main id="main-content" className="p-6">
```

---

#### 2. [Accesibilidad] Atributo `lang` incorrecto

**Archivo:** `index.html:2`

**Impacto:** El contenido está en español pero `lang="en"` engaña a lectores de pantalla y a herramientas de traducción.

**Solución:** Cambiar a `lang="es"`:

```html
<html lang="es">
```

---

#### 3. [Accesibilidad] Input de búsqueda sin etiqueta

**Archivo:** `src/components/layout/Header.tsx:52-58`

**Impacto:** El input de búsqueda no tiene `<label>` ni `aria-label`, dificultando su uso con lectores de pantalla.

**Solución:** Añadir `aria-label`:

```tsx
<Input
  type="search"
  placeholder="Buscar dominios..."
  aria-label="Buscar dominios"
  className="pl-10 ..."
  ...
/>
```

---

#### 4. [Accesibilidad] Botones solo con icono sin `aria-label`

**Archivo:** `src/components/layout/Header.tsx:63-97`

**Impacto:** Los botones Refresh, Notificaciones y Usuario usan solo `title`; algunos lectores no lo exponen como nombre accesible.

**Solución:** Añadir `aria-label` en los botones con icono:

```tsx
<Button
  ...
  aria-label="Actualizar datos"
  title="Actualizar datos"
>
<Button
  ...
  aria-label="Notificaciones"
  title="Notificaciones"
>
<Button
  ...
  aria-label="Menú de cuenta"
>
```

---

#### 5. [Rendimiento] Fuentes cargadas con `@import` bloqueante

**Archivo:** `src/index.css:1`

**Impacto:** `@import` bloquea el renderizado hasta cargar las fuentes de Google Fonts.

**Solución:** Cambiar a `<link rel="preconnect">` + `<link>` en `index.html`:

```html
<head>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&display=swap" rel="stylesheet">
</head>
```

Y eliminar la línea `@import url(...)` de `index.css`.

---

### Prioridad media

#### 6. [Accesibilidad] `<main>` sin rol explícito

**Archivo:** `src/components/layout/DashboardLayout.tsx`

**Impacto:** El elemento `main` es correcto semánticamente, pero añadir `role="main"` mejora compatibilidad con tecnologías antiguas.

**Solución (opcional):**

```tsx
<main id="main-content" role="main" className="p-6">
```

---

#### 7. [Accesibilidad] Formulario de búsqueda sin etiqueta asociada

**Archivo:** `src/components/layout/Header.tsx:50`

**Impacto:** El `<form>` no tiene etiqueta visible; `aria-label` en el input es suficiente, pero se podría mejorar con un `<label>` oculto.

**Solución:** Ya cubierto con `aria-label` en el input (punto 3).

---

#### 8. [Rendimiento] Títulos por ruta no dinámicos

**Archivo:** `index.html` (único documento)

**Impacto:** Todas las vistas comparten el mismo `<title>`, perdiendo contexto en pestañas y en resultados de búsqueda.

**Solución:** Usar React Helmet o `document.title` en cada página, por ejemplo:

```tsx
// En cada página o con un hook useDocumentTitle
useEffect(() => {
  document.title = `${pageTitle} | EDF Dashboard`;
}, [pageTitle]);
```

---

#### 9. [SEO] Meta `twitter:site` genérica

**Archivo:** `index.html:18`

**Impacto:** `@Lovable` no aplica a este proyecto; puede confundir o no aportar valor.

**Solución:** Cambiar a la cuenta real o eliminar si no hay cuenta de Twitter/X:

```html
<meta name="twitter:site" content="@tu_cuenta_o_eliminar" />
```

---

### Prioridad baja

#### 10. [Buenas prácticas] Comentarios TODO en producción

**Archivo:** `index.html:6,11`

**Impacto:** Comentarios tipo "TODO" no afectan al usuario, pero ensucian el código entregado.

**Solución:** Eliminar o sustituir por comentarios útiles.

---

#### 11. [SEO] Falta `og:url` y `og:locale`

**Archivo:** `index.html`

**Impacto:** Para compartir en redes sociales, `og:url` y `og:locale` ayudan a identificar el recurso y el idioma.

**Solución (opcional):**

```html
<meta property="og:url" content="https://tu-dominio.com/" />
<meta property="og:locale" content="es_ES" />
```

---

## Checklist rápido pre-despliegue

- [ ] Core Web Vitals en rango verde (LCP < 2.5s, INP < 200ms, CLS < 0.1)
- [ ] Sin errores de accesibilidad en Lighthouse/axe
- [ ] Sin errores en consola
- [ ] HTTPS configurado
- [ ] Meta tags presentes
- [ ] `lang="es"` en `<html>`

---

## Referencias

- [WCAG 2.1](https://www.w3.org/WAI/WCAG21/quickref/)
- [Web.dev - Performance](https://web.dev/performance/)
- [Google - Core Web Vitals](https://web.dev/vitals/)
