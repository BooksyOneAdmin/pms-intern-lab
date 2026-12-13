import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { BookingsPage } from "./pages/BookingsPage"
import "./index.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BookingsPage />
  </StrictMode>,
)
