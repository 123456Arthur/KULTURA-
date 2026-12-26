import { useState } from 'react';
import { AlertTriangle, BellRing, CheckCheck, Eye } from 'lucide-react';
import { api, dateLocale } from '../api';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';

type Alerte = {
  id: number;
  type: string;
  message: string;
  statut: string;
  created_at: string;
  page_code: string | null;
};

export const LIBELLES: Record<string, string> = {
  capture_tardive: 'Publication détectée tard',
  erreur_permission: 'Accès Meta refusé',
  collecte_echouee: 'Collecte échouée',
  collecte_en_retry: 'Nouvelle tentative de collecte',
  donnee_indisponible: 'Donnée indisponible',
  collecte_arretee: 'Collecte arrêtée',
  base_expiration: 'Base de données à migrer',
  page_silencieuse: 'Page sans publication récente',
  objectif_en_retard: 'Objectif en retard',
  publication_forte: 'Publication qui a fortement marché',
};

const GRAVITE: Record<string, 'haute' | 'moyenne' | 'info'> = {
  erreur_permission: 'haute',
  collecte_echouee: 'haute',
  capture_tardive: 'moyenne',
  collecte_en_retry: 'info',
  donnee_indisponible: 'info',
  collecte_arretee: 'haute',
  base_expiration: 'haute',
  page_silencieuse: 'moyenne',
  objectif_en_retard: 'moyenne',
  publication_forte: 'info',
};

export default function Alertes({ role }: { role: string }) {
  const alertes = useDonnees<Alerte[]>('/alerts');
  const [erreurAction, setErreurAction] = useState<string | null>(null);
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

  return (
    <>
      <Entete
        eyebrow="Surveillance"
        titre="Alertes"
        sous="Ce qui demande ton attention : accès refusé, collecte en échec, publication à vérifier."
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
        <div className="alertes">
          {liste.map((a) => {
            const gravite = GRAVITE[a.type] ?? 'info';
            return (
              <article key={a.id} className={`alerte ${gravite}`}>
                <div className="icone"><AlertTriangle /></div>
                <div style={{ display: 'grid', gap: 6, minWidth: 0 }}>
                  <div className="ligne" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                    <strong>{LIBELLES[a.type] ?? a.type}</strong>
                    <span className={`badge ${gravite}`}>{gravite === 'haute' ? 'Urgent' : gravite === 'moyenne' ? 'À vérifier' : 'Information'}</span>
                    {a.page_code && <span className="tag">{a.page_code}</span>}
                  </div>
                  <p className="discret" style={{ color: 'var(--texte-2)' }}>{a.message}</p>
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
        </div>
      )}
    </>
  );
}
