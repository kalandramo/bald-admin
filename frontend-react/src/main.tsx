import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import "@fontsource/chakra-petch/500.css"
import "@fontsource/ibm-plex-mono/400.css"
import "@fontsource-variable/noto-sans-sc"
import "./app/styles/index.css"

const container = document.getElementById("root")
if (!container)
  throw new Error("missing #root container")

createRoot(container).render(
  <StrictMode>
    <main className="font-sans text-amber">bald-admin</main>
  </StrictMode>
)
