# Welcome to your Lovable project

## Project info

**URL**: <https://lovable.dev/projects/REPLACE_WITH_PROJECT_ID>

## How can I edit this code?

There are several ways of editing your application.
**Use Lovable**

Simply visit the [Lovable Project](https://lovable.dev/projects/REPLACE_WITH_PROJECT_ID) and start prompting.

Changes made via Lovable will be committed automatically to this repo.
**Use your preferred IDE**

If you want to work locally using your own IDE, you can clone this repo and push changes. Pushed changes will also be reflected in Lovable.

The only requirement is having Node.js & npm installed - [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating)

Follow these steps:

```sh
# Step 1: Clone the repository using the project's Git URL.
git clone <YOUR_GIT_URL>

# Step 2: Navigate to the project directory.
cd <YOUR_PROJECT_NAME>

# Step 3: Install the necessary dependencies.
npm i

# Step 4: Start the development server with auto-reloading and an instant preview.
npm run dev
```

## Integración con Plesk

El dashboard puede mostrar datos en vivo desde tu servidor Plesk. Para activarlo:

1. **Configura las variables de entorno** en `.env`:

   ```sh
   PLESK_URL=https://tu-servidor.plesk.page:8443
   PLESK_API_KEY=tu-api-key-de-plesk
   ```

2. **Inicia el backend proxy** (en una terminal):

   ```sh
   npm run dev:server
   ```

3. **Inicia el frontend** (en otra terminal):

   ```sh
   npm run dev
   ```

   O usa ambos a la vez:

   ```sh
   npm run dev:all
   ```

Si el backend no está corriendo, el dashboard usará datos de ejemplo.

**Probar conexión a Plesk:**

```sh
curl http://localhost:3002/api/plesk-test
```

Si falla, revisa PLESK_URL, PLESK_API_KEY y que la API key no tenga restricción de IP.

**CPU:** Plesk devuelve l1 en % (0-100). Se usa directamente y se limita a 100.
**Edit a file directly in GitHub**

- Navigate to the desired file(s).
- Click the "Edit" button (pencil icon) at the top right of the file view.
- Make your changes and commit the changes.
**Use GitHub Codespaces**

- Navigate to the main page of your repository.
- Click on the "Code" button (green button) near the top right.
- Select the "Codespaces" tab.
- Click on "New codespace" to launch a new Codespace environment.
- Edit files directly within the Codespace and commit and push your changes once you're done.

## What technologies are used for this project?

This project is built with:

- Vite
- TypeScript
- React
- shadcn-ui
- Tailwind CSS

## How can I deploy this project?

Simply open [Lovable](https://lovable.dev/projects/REPLACE_WITH_PROJECT_ID) and click on Share -> Publish.

## Can I connect a custom domain to my Lovable project?

Yes, you can!

To connect a domain, navigate to Project > Settings > Domains and click Connect Domain.

Read more here: [Setting up a custom domain](https://docs.lovable.dev/features/custom-domain#custom-domain)
