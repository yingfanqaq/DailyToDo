import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { PetApp } from "./features/pet/PetApp";
import { isPetWindow } from "./features/pet/petWindow";
import "./styles/tokens.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {isPetWindow() ? <PetApp /> : <App />}
  </React.StrictMode>
);
