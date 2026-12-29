import { Component, type ReactNode } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

type Etat = { erreur: boolean };

/**
 * Un écran qui ne se charge pas (réseau coupé, mise à jour pendant l’utilisation) ne vide plus toute l’application :
 * la navigation reste disponible, et « Recharger la page » relance l’écran. Aucune donnée n’est modifiée.
 */
export class LimiteErreurEcran extends Component<{ children?: ReactNode }, Etat> {
  state: Etat = { erreur: false };

  static getDerivedStateFromError(): Etat {
    return { erreur: true };
  }

  render(): ReactNode {
    if (!this.state.erreur) return this.props.children;
    return (
      <section className="carte erreur-ecran" role="alert">
        <AlertTriangle aria-hidden="true" />
        <h2>Cet écran ne s’est pas chargé</h2>
        <p className="discret">Vérifie ta connexion, puis recharge la page. Aucune donnée n’a été modifiée.</p>
        <button type="button" className="secondaire" onClick={() => window.location.reload()}>
          <RefreshCw aria-hidden="true" /> Recharger la page
        </button>
      </section>
    );
  }
}
