import React from "react";
import { createRoot } from "react-dom/client";
import "./styles/envora.css";
import { Provider, useApp } from "./hooks/store";
import Shell from "./layouts/Shell";
import Login from "./pages/Login";
import Overview from "./pages/Overview";
import Site from "./pages/Site";
import WhatIf from "./pages/WhatIf";
import Explain from "./pages/Explain";
import Twin from "./pages/Twin";
import Risk from "./pages/Risk";
import Capacity from "./pages/Capacity";
import Cooling from "./pages/Cooling";

class Boundary extends React.Component<any, { e: any }> {
  state = { e: null as any };
  static getDerivedStateFromError(e: any) { return { e }; }
  render() { return this.state.e ? <div className="disclaimer" role="alert">⚠ This view failed to render: {String(this.state.e.message || this.state.e)} <button className="btn sm" onClick={() => this.setState({ e: null })}>Retry</button></div> : this.props.children; }
}
function Router() {
  const { route, user } = useApp();
  if (!user) return <Login />;
  const P = route.startsWith("/site") ? Site : route.startsWith("/whatif") ? WhatIf : route.startsWith("/explain") ? Explain : route.startsWith("/twin") ? Twin : route.startsWith("/risk") ? Risk : route.startsWith("/capacity") ? Capacity : route.startsWith("/cooling") ? Cooling : Overview;
  return <Shell><Boundary key={route}><P /></Boundary></Shell>;
}
createRoot(document.getElementById("root")!).render(<Provider><Router /></Provider>);
