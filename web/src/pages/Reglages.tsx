import { useState } from 'react';
import { Download, FileSpreadsheet, Save } from 'lucide-react';
import { A_COMPLETER, api, nombre, type SessionUtilisateur } from '../api';
import { Avatar, BoutonFichier, Erreur, Statut, useDonnees } from '../ui';
import { MonCompte } from './MonCompte';
import { GestionComptes, JournalSecurite, TentativesSuspectes } from './GestionComptes';

type PageReglages = {
  code: string;
  nom: string;
  domaine: string | null;
  statut: 'actif' | 'en_attente_acces';
  followers_cibles: number;
  followers_actuels: number | null;
  acces_configure: boolean;
  identifiant_resolu: boolean;
  a_photo_profil: boolean;
  statut_objectif: string;
};

type Etat = { type: 'ok' | 'erreur'; texte: string } | null;

function LigneReglages({ page, admin, onEnregistre }: { page: PageReglages; admin: boolean; onEnregistre: () => void }) {
  const [token, setToken] = useState('');
  const [statut, setStatut] = useState<PageReglages['statut']>(page.statut);
  const [cibles, setCibles] = useState(String(page.followers_cibles));
  const [enCours, setEnCours] = useState(false);
  const [etat, setEtat] = useState<Etat>(null);

  async function enregistrer() {
    setEnCours(true);
    setEtat(null);
    const corps: Record<string, unknown> = { statut, followers_cibles: Number(cibles) };
    if (token.trim() !== '') corps.token = token.trim();
    try {
      await api(`/pages/${page.code}/reglages`, { method: 'PUT', body: JSON.stringify(corps) });
      setToken('');
      setEtat({ type: 'ok', texte: 'Enregistré.' });
      onEnregistre();
    } catch (err) {
      setEtat({ type: 'erreur', texte: (err as Error).message });
    } finally {
      setEnCours(false);
    }
  }

  return (
    <article className="ligne-reglage">
      <div className="ligne-entete">
        <Avatar code={page.code} nom={page.nom} src={page.a_photo_profil ? `/api/medias/pages/${page.code}/profil` : null} />
        <div className="titre">
          <strong>{page.nom}</strong>
          <p>
            {page.domaine ?? A_COMPLETER} · Abonnés : {page.followers_actuels === null ? A_COMPLETER : nombre(page.followers_actuels)} / {nombre(page.followers_cibles)}
          </p>
        </div>
        <Statut valeur={page.statut_objectif} />
        <span className={`badge ${page.statut === 'actif' ? 'collecte' : 'attente'}`}>
          {page.statut === 'actif' ? 'Collecte active' : 'En attente d’accès'}
        </span>
      </div>
      <p className="discret">
        Token Meta : {page.acces_configure ? 'enregistré' : 'à saisir'} · Identifiant Facebook : {page.identifiant_resolu ? 'résolu' : A_COMPLETER}
      </p>
      {admin && (
        <div className="formulaire">
          <div className="deux">
            <label className="champ">
              Nouveau token Meta (facultatif)
              <input
                type="password"
                autoComplete="off"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder={page.acces_configure ? 'Laisser vide pour garder le token actuel' : 'Coller le token ici'}
              />
            </label>
            <label className="champ">
              Objectif d’abonnés
              <input inputMode="numeric" value={cibles} onChange={(e) => setCibles(e.target.value)} />
            </label>
          </div>
          <div className="deux">
            <label className="champ">
              Statut
              <select value={statut} onChange={(e) => setStatut(e.target.value as PageReglages['statut'])}>
                <option value="en_attente_acces">En attente d’accès</option>
                <option value="actif">Collecte active</option>
              </select>
            </label>
            <div className="ligne-action" style={{ alignSelf: 'end' }}>
              <button type="button" onClick={enregistrer} disabled={enCours}>
                <Save /> {enCours ? 'Enregistrement…' : 'Enregistrer'}
              </button>
              {etat && <span className={etat.type === 'ok' ? 'ok' : 'erreur'}>{etat.texte}</span>}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

/** Sauvegarde complète : téléchargement, puis restauration qui n'ajoute que les lignes absentes. */
function SauvegardeComplete({ onRestaure }: { onRestaure: () => void }) {
  const [fichier, setFichier] = useState<File | null>(null);
  const [enCours, setEnCours] = useState(false);
  const [etat, setEtat] = useState<Etat>(null);

  async function restaurer() {
    if (!fichier) return;
    const confirme = window.confirm(
      'Restaurer cette sauvegarde ? Les données déjà présentes sont conservées : seules les lignes absentes sont ajoutées.',
    );
    if (!confirme) return;
    setEnCours(true);
    setEtat(null);
    try {
      const contenu = await fichier.text();
      const reponse = await fetch('/api/sauvegarde/restauration', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: contenu,
      });
      const corps = (await reponse.json().catch(() => ({}))) as {
        erreur?: string;
        tables?: Record<string, { ajoutees: number }>;
      };
      if (!reponse.ok) throw new Error(corps.erreur ?? 'La restauration a été refusée.');
      const ajoutees = Object.values(corps.tables ?? {}).reduce((somme, table) => somme + table.ajoutees, 0);
      setEtat({ type: 'ok', texte: `Restauration terminée : ${nombre(ajoutees)} ligne(s) ajoutée(s).` });
      setFichier(null);
      onRestaure();
    } catch (err) {
      setEtat({ type: 'erreur', texte: (err as Error).message });
    } finally {
      setEnCours(false);
    }
  }

  return (
    <div className="sauvegarde">
      <div className="sauvegarde-bloc">
        <strong>Télécharger une sauvegarde</strong>
        <p className="discret">
          Toutes les données : pages, publications, mesures, photos, alertes et idées. Les comptes et les mots de passe ne sont jamais inclus.
          Le token Meta reste chiffré : gardez la même clé TOKEN_ENCRYPTION_KEY pour le restaurer.
        </p>
        <a className="bouton" href="/api/sauvegarde" download><Download /> Télécharger la sauvegarde (JSON)</a>
      </div>
      <div className="sauvegarde-bloc">
        <strong>Restaurer une sauvegarde</strong>
        <p className="discret">Les lignes déjà présentes ne sont pas modifiées : la restauration peut être relancée sans créer de doublon.</p>
        <input type="file" accept="application/json,.json" onChange={(e) => setFichier(e.target.files?.[0] ?? null)} />
        <div className="ligne-action">
          <button type="button" onClick={restaurer} disabled={!fichier || enCours}>
            <Save /> {enCours ? 'Restauration en cours…' : 'Restaurer ce fichier'}
          </button>
          {etat && <span className={etat.type === 'ok' ? 'ok' : 'erreur'}>{etat.texte}</span>}
        </div>
      </div>
    </div>
  );
}

export default function Reglages({ role, moi }: { role: string; moi: SessionUtilisateur }) {
  const admin = role === 'administrateur';
  const pages = useDonnees<PageReglages[]>('/pages');

  return (
    <>
      <header className="entete">
        <div>
          <div className="eyebrow">Administration</div>
          <h1>Réglages</h1>
          <p className="sous-titre">
            {admin ? 'Renseigne ici les accès Meta : la collecte démarre automatiquement à la passe suivante.' : 'Lecture seule : seul un administrateur modifie ces réglages.'}
          </p>
        </div>
      </header>
      {pages.erreur && <Erreur texte={pages.erreur} />}
      <section className="section">
        <div className="section-entete"><h2>Pages et accès Meta</h2></div>
        <div className="reglages">
          {(pages.donnees ?? []).map((p) => (
            <LigneReglages key={p.code} page={p} admin={admin} onEnregistre={pages.recharger} />
          ))}
        </div>
        <p className="discret" style={{ marginTop: 14 }}>
          Le token est chiffré dès l’enregistrement et n’est jamais réaffiché.
        </p>
      </section>
      <section className="section">
        <div className="section-entete"><h2>Exports</h2></div>
        <div className="carte" style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <BoutonFichier chemin="/exports/pilotage.xlsx" nom="pilotage-reseaux.xlsx" libelle="Télécharger le tableau Excel complet" icone={<FileSpreadsheet />} />
          <BoutonFichier chemin="/exports/publications.csv" nom="publications.csv" libelle="Publications (CSV)" icone={<Download />} secondaire />
          <BoutonFichier chemin="/exports/releves.csv" nom="releves.csv" libelle="Tous les relevés (CSV)" icone={<Download />} secondaire />
          <span className="discret">Une donnée pas encore collectée s’écrit « À compléter ». Une donnée que Meta ne fournit pas s’écrit « Donnée indisponible ». Jamais 0.</span>
        </div>
      </section>
      {admin && (
        <section className="section">
          <div className="section-entete"><h2>Sauvegarde complète</h2></div>
          <div className="carte">
            <SauvegardeComplete onRestaure={pages.recharger} />
          </div>
        </section>
      )}
      <section className="section">
        <div className="section-entete"><h2>Mon compte</h2></div>
        <div className="carte">
          <MonCompte moi={moi} />
        </div>
      </section>
      {admin && (
        <>
          <section className="section">
            <div className="section-entete"><h2>Administrateurs et accès</h2></div>
            <div className="carte">
              <GestionComptes moi={moi} />
            </div>
          </section>
          {admin && (
            <section className="section">
              <div className="section-entete"><h2>Journal de sécurité</h2></div>
              <div className="carte">
                <JournalSecurite />
                <TentativesSuspectes />
              </div>
            </section>
          )}
        </>
      )}
      <section className="section">
        <div className="section-entete"><h2>Alertes et seuils</h2></div>
        <div className="carte">
          <p className="discret">
            Seuils proposés, à valider : publication au-dessus de 2 fois la moyenne de la page ; aucune publication depuis 7 jours ; objectif en retard selon les dates saisies.
          </p>
        </div>
      </section>
    </>
  );
}
