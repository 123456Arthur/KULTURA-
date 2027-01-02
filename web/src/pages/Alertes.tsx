import { useState } from 'react';
import { AlertTriangle, BellRing, CheckCheck, Eye, Lightbulb } from 'lucide-react';
import { api, dateLocale } from '../api';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';
import { LIBELLES } from '../lib/alertes-libelles';

type Alerte = {
  id: number;
  type: string;
  message: string;
  statut: string;
  created_at: string;
  page_code: string | null;
  page_nom?: string | null;
  /** Ce qu’il faut faire, selon le type d’alerte (calculé par le serveur). */
  solution: string;
};

type Gravite = 'haute' | 'moyenne' | 'info';

const GRAVITE: Record<string, Gravite> = {
  erreur_permission: 'haute',
  collecte_echouee: 'haute',
  capture_tardive: 'moyenne',
  collecte_en_retry: 'info',
  donnee_indisponible: 'info',
  collecte_arretee: 'haute',
  base_expiration: 'haute',
  base_pleine: 'haute',
  page_silencieuse: 'moyenne',
  objectif_en_retard: 'moyenne',
  publication_forte: 'info',
};

const LIBELLE_GRAVITE: Record<Gravite, string> = { haute: 'Urgent', moyenne: 'À vérifier', info: 'Information' };
const ORDRE: Record<Gravite, number> = { haute: 0, moyenne: 1, info: 2 };
const graviteDe = (a: Alerte): Gravite => GRAVITE[a.type] ?? 'info';

export default function Alertes({ role }: { role: string }) {
  const alertes = useDonnees<Alerte[]>('/alerts');
  const [erreurAction, setErreurAction] = useState<string | null>(null);
  const [filtre, setFiltre] = useState<Gravite | 'toutes'>('toutes');
  const peutAgir = role !== 'lecteur';

  async function changer(id: number, statut: 'vue' | 'resolue') {
    setErreurAction(null);
    try {
      await api(`/alerts/${id}`, { method: 'PATCH', body: JSON.stringify({ statut }) });
      alertes.recharger();
    } catch (err) {
      setErreurAction((err as Error).message);
    }
  }

  const liste = alertes.donnees;
  // Les plus urgentes d’abord, puis les plus récentes.
  const triees = liste
    ? [...liste].sort((a, b) => ORDRE[graviteDe(a)] - ORDRE[graviteDe(b)] || b.created_at.localeCompare(a.created_at))
    : [];
  const affichees = filtre === 'toutes' ? triees : triees.filter((a) => graviteDe(a) === filtre);
  const compte = (g: Gravite) => triees.filter((a) => graviteDe(a) === g).length;

  return (
    <>
      <Entete
        eyebrow="Surveillance"
        titre="Alertes"
        sous="Chaque alerte dit ce qui se passe et ce qu’il faut faire. Elles se mettent à jour à chaque collecte."
      />
      {alertes.erreur && <Erreur texte={alertes.erreur} />}
      {erreurAction && <Erreur texte={erreurAction} />}
      {!liste && !alertes.erreur && <Chargement n={3} />}
      {liste && liste.length === 0 && (
        <Vide icone={<BellRing />} titre="Aucune alerte ouverte">
          Les alertes apparaissent ici automatiquement pendant la collecte.
        </Vide>
      )}
      {liste && liste.length > 0 && (
        <>
          <div className="filtres-alertes" role="group" aria-label="Filtrer par gravité">
            {(['toutes', 'haute', 'moyenne', 'info'] as const).map((f) => {
              const libelle = f === 'toutes' ? 'Toutes' : LIBELLE_GRAVITE[f];
              const nombre = f === 'toutes' ? triees.length : compte(f);
              return (
                <button
                  key={f}
                  type="button"
                  className={filtre === f ? undefined : 'secondaire'}
                  aria-pressed={filtre === f}
                  onClick={() => setFiltre(f)}
                >
                  {libelle} <span className="compteur-filtre">{nombre}</span>
                </button>
              );
            })}
          </div>
          <div className="alertes">
            {affichees.map((a) => {
              const gravite = graviteDe(a);
              return (
                <article key={a.id} className={`alerte ${gravite}`}>
                  <div className="icone"><AlertTriangle /></div>
                  <div style={{ display: 'grid', gap: 8, minWidth: 0 }}>
                    <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      <strong>{LIBELLES[a.type] ?? a.type}</strong>
                      <span className={`badge ${gravite}`}>{LIBELLE_GRAVITE[gravite]}</span>
                      {a.statut === 'vue' && <span className="tag">Vue</span>}
                      {(a.page_nom ?? a.page_code) && <span className="tag">{a.page_nom ?? a.page_code}</span>}
                    </div>
                    <p className="discret" style={{ color: 'var(--texte-2)' }}>{a.message}</p>
                    {a.solution && (
                      <div className="alerte-solution">
                        <Lightbulb size={16} aria-hidden="true" />
                        <div>
                          <strong>Que faire</strong>
                          <p>{a.solution}</p>
                        </div>
                      </div>
                    )}
                    <span className="discret">{dateLocale(a.created_at)}</span>
                  </div>
                  {peutAgir && (
                    <div className="actions">
                      {a.statut === 'ouverte' && (
                        <button type="button" className="secondaire" onClick={() => changer(a.id, 'vue')}>
                          <Eye /> Vue
                        </button>
                      )}
                      <button type="button" onClick={() => changer(a.id, 'resolue')}>
                        <CheckCheck /> Résolue
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
            {affichees.length === 0 && <p className="discret">Aucune alerte dans cette catégorie.</p>}
          </div>
        </>
      )}
    </>
  );
}
