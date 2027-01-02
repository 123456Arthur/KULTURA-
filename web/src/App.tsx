import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import {
  Bell, Bot, CalendarDays, ClipboardCheck, FileText, Flag, Images, Layers, LayoutDashboard, Lightbulb, LogOut,
  Menu as MenuIcone, PenLine, Radar, Settings, Target, Trophy, X,
} from 'lucide-react';
import { api, ErreurServeurEnVeille, EVENEMENT_SESSION, type SessionUtilisateur } from './api';
import { pointsAttention } from './lib/alertes-libelles';
import Login from './pages/Login';
import ReinitialiserMotDePasse from './pages/ReinitialiserMotDePasse';
import { Chargement } from './ui';
import { LimiteErreurEcran } from './ErreurRoute';
import './fonctions.css';

// Chaque écran se charge à sa première visite : le premier affichage est plus léger et plus rapide.
const Global = lazy(() => import('./pages/Global'));
const PagesListe = lazy(() => import('./pages/PagesListe'));
const Cap2027 = lazy(() => import('./pages/Cap2027'));
const Debrief = lazy(() => import('./pages/Debrief'));
const ProgrammeSemaine = lazy(() => import('./pages/ProgrammeSemaine'));
const PageDetail = lazy(() => import('./pages/PageDetail'));
const Publications = lazy(() => import('./pages/Publications'));
const Top = lazy(() => import('./pages/Top'));
const Idees = lazy(() => import('./pages/Idees'));
const Concurrents = lazy(() => import('./pages/Concurrents'));
const Alertes = lazy(() => import('./pages/Alertes'));
const Reglages = lazy(() => import('./pages/Reglages'));
const Coach = lazy(() => import('./pages/Coach'));
const Agents = lazy(() => import('./pages/Agents'));
const StudioContenu = lazy(() => import('./pages/StudioContenu'));
const Rapports = lazy(() => import('./pages/Rapports'));
const RapportPage = lazy(() => import('./pages/Rapports').then((m) => ({ default: m.RapportPage })));
import { EcranChangementMotDePasse } from './pages/MonCompte';

type Lien = { to: string; libelle: string; icone: ReactNode; fin?: boolean; compteur?: number };

/** Navigation groupée par usage : piloter (où en suis-je), publier (que faire), analyser (pourquoi). */
function groupesDeNavigation(nbAlertes: number): { titre: string; liens: Lien[] }[] {
  return [
    {
      titre: 'Piloter',
      liens: [
        { to: '/', libelle: 'Tableau de bord', icone: <LayoutDashboard />, fin: true },
        { to: '/cap', libelle: 'Cap 2027', icone: <Flag /> },
        { to: '/debrief', libelle: 'Débrief', icone: <ClipboardCheck /> },
        { to: '/alertes', libelle: 'Alertes', icone: <Bell />, compteur: nbAlertes },
      ],
    },
    {
      titre: 'Publier',
      liens: [
        { to: '/semaine', libelle: 'Programme', icone: <CalendarDays /> },
        { to: '/studio', libelle: 'Atelier de texte', icone: <PenLine /> },
        { to: '/idees', libelle: 'Idées', icone: <Lightbulb /> },
        { to: '/coach', libelle: 'Mon coach', icone: <Target /> },
      ],
    },
    {
      titre: 'Analyser',
      liens: [
        { to: '/pages', libelle: 'Pages', icone: <Layers /> },
        { to: '/publications', libelle: 'Publications', icone: <Images /> },
        { to: '/classement', libelle: 'Classement', icone: <Trophy /> },
        { to: '/concurrents', libelle: 'Veille', icone: <Radar /> },
        { to: '/rapports', libelle: 'Rapports', icone: <FileText /> },
        { to: '/agents', libelle: 'Agents IA', icone: <Bot /> },
      ],
    },
  ];
}

/** Raccourcis du téléphone : les quatre écrans de la routine, et le menu complet. */
const ONGLETS: Lien[] = [
  { to: '/', libelle: 'Accueil', icone: <LayoutDashboard />, fin: true },
  { to: '/cap', libelle: 'Cap', icone: <Flag /> },
  { to: '/semaine', libelle: 'Programme', icone: <CalendarDays /> },
  { to: '/debrief', libelle: 'Débrief', icone: <ClipboardCheck /> },
];

function LiensGroupes({ groupes, onChoix }: { groupes: { titre: string; liens: Lien[] }[]; onChoix?: () => void }) {
  return (
    <>
      {groupes.map((g) => (
        <div key={g.titre} className="nav-groupe">
          <p className="nav-titre">{g.titre}</p>
          {g.liens.map((l) => (
            <NavLink key={l.to} to={l.to} end={l.fin} onClick={onChoix} className={({ isActive }) => `nav-lien${isActive ? ' actif' : ''}`}>
              {l.icone}
              <span>{l.libelle}</span>
              {l.compteur ? <span className="nav-compteur" aria-label={`${l.compteur} alertes`}>{l.compteur}</span> : null}
            </NavLink>
          ))}
        </div>
      ))}
    </>
  );
}

function Coque({ session, onDeconnecte }: { session: SessionUtilisateur; onDeconnecte: () => void }) {
  const { pathname } = useLocation();
  const [nbAlertes, setNbAlertes] = useState(0);
  const [menuOuvert, setMenuOuvert] = useState(false);
  const boutonMenu = useRef<HTMLButtonElement>(null);
  const tiroir = useRef<HTMLDivElement>(null);
  const role = session.role;
  const groupes = groupesDeNavigation(nbAlertes);

  useEffect(() => {
    api<{ type: string; statut?: string }[]>('/alerts').then((a) => setNbAlertes(pointsAttention(a).length)).catch(() => setNbAlertes(0));
  }, [pathname]);

  // Le menu du téléphone se ferme à chaque changement d'écran.
  useEffect(() => { setMenuOuvert(false); }, [pathname]);

  // Menu ouvert : la page derrière ne défile plus, Échap ferme, le focus va au menu puis revient au bouton.
  useEffect(() => {
    if (!menuOuvert) return;
    const avant = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    tiroir.current?.querySelector<HTMLElement>('a, button')?.focus();
    const surTouche = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOuvert(false); };
    window.addEventListener('keydown', surTouche);
    const bouton = boutonMenu.current;
    return () => {
      document.body.style.overflow = avant;
      window.removeEventListener('keydown', surTouche);
      bouton?.focus();
    };
  }, [menuOuvert]);

  async function deconnecter() {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    onDeconnecte();
  }

  return (
    <div className="app">
      <aside className="lateral" aria-label="Navigation principale">
        <NavLink to="/" className="lateral-marque" aria-label="Tableau de bord">
          <img src="/logo-marque.png" alt="Pilotage des réseaux" width={1537} height={290} />
        </NavLink>
        <nav className="lateral-nav" aria-label="Écrans">
          <LiensGroupes groupes={groupes} />
        </nav>
        <div className="lateral-pied">
          <NavLink to="/reglages" className={({ isActive }) => `nav-lien${isActive ? ' actif' : ''}`}>
            <Settings /><span>Réglages</span>
          </NavLink>
          <div className="lateral-compte">
            <span className="lateral-nom" title={session.nom}>{session.nom}</span>
            <button type="button" className="lateral-sortie" onClick={deconnecter} aria-label="Se déconnecter">
              <LogOut />
            </button>
          </div>
        </div>
      </aside>

      <header className="entete-mobile">
        <NavLink to="/" className="entete-mobile-marque" aria-label="Tableau de bord">
          <img src="/logo-marque.png" alt="Pilotage des réseaux" width={1537} height={290} />
        </NavLink>
        <NavLink to="/alertes" className="entete-mobile-alertes" aria-label={`Alertes${nbAlertes ? ` : ${nbAlertes}` : ''}`}>
          <Bell />
          {nbAlertes ? <span className="nav-compteur">{nbAlertes}</span> : null}
        </NavLink>
      </header>

      <main className="contenu">
        <LimiteErreurEcran key={pathname}>
        <Suspense fallback={<Chargement n={4} />}>
          <Routes>
            <Route path="/" element={<Global />} />
            <Route path="/cap" element={<Cap2027 />} />
            <Route path="/debrief" element={<Debrief />} />
            <Route path="/semaine" element={<ProgrammeSemaine />} />
            <Route path="/pages" element={<PagesListe />} />
            <Route path="/pages/:code" element={<PageDetail role={role} />} />
            <Route path="/publications" element={<Publications />} />
            <Route path="/coach" element={<Coach />} />
            <Route path="/agents" element={<Agents />} />
            <Route path="/studio" element={<StudioContenu role={role} />} />
            <Route path="/classement" element={<Top />} />
            <Route path="/idees" element={<Idees role={role} />} />
            <Route path="/concurrents" element={<Concurrents role={role} />} />
            <Route path="/rapports" element={<Rapports />} />
            <Route path="/rapports/:code" element={<RapportPage />} />
            <Route path="/alertes" element={<Alertes role={role} />} />
            <Route path="/reglages" element={<Reglages role={role} moi={session} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </Suspense>
        </LimiteErreurEcran>
        <footer className="mention-droits">Pilotage des réseaux · application privée · tous droits réservés</footer>
      </main>

      <nav className="onglets" aria-label="Raccourcis">
        {ONGLETS.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.fin} className={({ isActive }) => `onglet${isActive ? ' actif' : ''}`}>
            {l.icone}<span>{l.libelle}</span>
          </NavLink>
        ))}
        <button
          ref={boutonMenu}
          type="button"
          className={`onglet${menuOuvert ? ' actif' : ''}`}
          aria-expanded={menuOuvert}
          aria-controls="menu-complet"
          onClick={() => setMenuOuvert((v) => !v)}
        >
          <MenuIcone /><span>Menu</span>
        </button>
      </nav>

      {menuOuvert && (
        <div className="tiroir-fond" onClick={() => setMenuOuvert(false)}>
          <div
            id="menu-complet"
            ref={tiroir}
            className="tiroir"
            role="dialog"
            aria-modal="true"
            aria-label="Menu"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="tiroir-tete">
              <span className="tiroir-nom">{session.nom}</span>
              <button type="button" className="tiroir-fermer" onClick={() => setMenuOuvert(false)} aria-label="Fermer le menu">
                <X />
              </button>
            </div>
            <div className="tiroir-liens">
              <LiensGroupes groupes={groupes} onChoix={() => setMenuOuvert(false)} />
              <div className="nav-groupe">
                <p className="nav-titre">Compte</p>
                <NavLink to="/reglages" className={({ isActive }) => `nav-lien${isActive ? ' actif' : ''}`}>
                  <Settings /><span>Réglages</span>
                </NavLink>
                <button type="button" className="nav-lien" onClick={deconnecter}>
                  <LogOut /><span>Déconnexion</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** Essais automatiques pendant le réveil du serveur gratuit : 12 essais espacés de 5 s, soit environ une minute. */
const ESSAIS_REVEIL_MAX = 12;
const DELAI_REVEIL_MS = 5000;

/** Écran d'attente pendant le réveil du serveur. Il se relance seul, puis propose « Réessayer ». */
function EcranReveil({ echec, onReessayer }: { echec: boolean; onReessayer: () => void }) {
  return (
    <div className="connexion-fond">
      <div className="connexion" role="status" aria-live="polite">
        <img className="connexion-logo" src="/logo-pilotage.png" alt="Pilotage. Voir. Comprendre. Piloter." width={1537} height={366} />
        <div>
          <h1>{echec ? 'Le serveur ne répond pas' : 'Un instant…'}</h1>
          <p className="sous-titre">
            {echec
              ? 'Le serveur ne répond toujours pas. Vérifie ta connexion internet, puis réessaie.'
              : 'Le serveur se réveille : l’hébergement gratuit met environ une minute à démarrer. La page se rechargera toute seule.'}
          </p>
        </div>
        {echec && <button type="button" onClick={onReessayer}>Réessayer</button>}
      </div>
    </div>
  );
}

export default function App() {
  // undefined : vérification en cours · null : déconnecté · profil : connecté.
  const [session, setSession] = useState<SessionUtilisateur | null | undefined>(undefined);
  // Serveur en veille : nombre d'essais faits, et échec définitif après le dernier essai.
  const [reveil, setReveil] = useState<{ essais: number; echec: boolean } | null>(null);
  // Explication affichée sur la page de connexion (session expirée).
  const [raison, setRaison] = useState<string | null>(null);
  const [relance, setRelance] = useState(0);
  const { pathname } = useLocation();

  useEffect(() => {
    let actif = true;
    let essais = 0;
    let minuteur: number | undefined;

    const verifier = (sessionExpiree: boolean) => {
      window.clearTimeout(minuteur);
      api<SessionUtilisateur>('/me')
        .then((s) => {
          if (!actif) return;
          setReveil(null);
          setRaison(null);
          setSession(s);
        })
        .catch((err: unknown) => {
          if (!actif) return;
          if (err instanceof ErreurServeurEnVeille) {
            essais += 1;
            if (essais > ESSAIS_REVEIL_MAX) {
              setReveil({ essais, echec: true });
              return;
            }
            setReveil({ essais, echec: false });
            minuteur = window.setTimeout(() => verifier(sessionExpiree), DELAI_REVEIL_MS);
            return;
          }
          setReveil(null);
          setRaison(sessionExpiree ? 'Ta session a expiré (inactivité ou fin de session). Reconnecte-toi pour continuer.' : null);
          setSession(null);
        });
    };

    // Session expirée pendant l'utilisation : une requête a reçu 401.
    const surSessionAVerifier = () => {
      essais = 0;
      verifier(true);
    };
    verifier(false);
    window.addEventListener(EVENEMENT_SESSION, surSessionAVerifier);
    return () => {
      actif = false;
      window.clearTimeout(minuteur);
      window.removeEventListener(EVENEMENT_SESSION, surSessionAVerifier);
    };
  }, [relance]);

  // Lien reçu par e-mail : accessible sans session, même si une autre personne est connectée sur cet appareil.
  if (pathname === '/reinitialiser') return <ReinitialiserMotDePasse />;
  if (session === undefined) {
    if (reveil) {
      return <EcranReveil echec={reveil.echec} onReessayer={() => { setReveil(null); setRelance((r) => r + 1); }} />;
    }
    return <div className="chargement-plein"><div className="squelette" style={{ width: 180, minHeight: 12 }} /></div>;
  }
  if (session === null) {
    return <Login onConnecte={(s) => { setRaison(null); setSession(s); }} raison={raison} />;
  }
  if (session.doitChangerMotDePasse) {
    return (
      <EcranChangementMotDePasse
        nom={session.nom}
        onChange={() => setSession({ ...session, doitChangerMotDePasse: false })}
        onDeconnecte={() => setSession(null)}
      />
    );
  }
  return <Coque session={session} onDeconnecte={() => setSession(null)} />;
}
