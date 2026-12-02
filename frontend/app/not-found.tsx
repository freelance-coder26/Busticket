import Link from "next/link";
import Navbar from "../components/Navbar";

export default function NotFound() {
  return (
    <div className="login-screen">
      <Navbar />
      <div className="login-screen-body">
        <div className="login-decoration" />
        <div className="login-card">
          <h1>Page introuvable</h1>
          <p className="muted">Cette page n’existe pas ou plus. Vérifiez l’adresse, ou revenez à l’accueil.</p>
          <Link className="button button-primary" href="/">Retour à l’accueil</Link>
        </div>
      </div>
    </div>
  );
}
