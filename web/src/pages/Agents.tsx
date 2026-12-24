// Agents IA : cinq agents à règles fixes. Chacun lit une partie des chiffres réels de la page,
// cite ses preuves et propose une action. Rien n’est publié à votre place.
import { CalendarDays, Eye, Heart, PenLine, Users, type LucideIcon } from 'lucide-react';
import { ChoixPage, useChoixPage } from '../expert/ChoixPage';
import type { ExpertDonnees } from '../expert/types';
import { construireAgents, type EtatAgent, type IdAgent } from '../lib/agents';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';

const ICONES: Record<IdAgent, LucideIcon> = {
  abonnes: Users,
  portee: Eye,
  engagement: Heart,
  legendes: PenLine,
  planning: CalendarDays,
};

const LIBELLES: Record<EtatAgent, string> = {
  succes: 'Bon',
  attention: 'À surveiller',
  alerte: 'Action requise',
  indisponible: 'Donnée indisponible',
};

const ORDRE: EtatAgent[] = ['alerte', 'attention', 'succes', 'indisponible'];

export default function Agents() {
  const { liste, code, pages, choisir } = useChoixPage();
  const expert = useDonnees<ExpertDonnees>(code ? `/pages/${encodeURIComponent(code)}/expert` : null);
  const d = expert.donnees;
  const agents = d ? construireAgents(d) : [];
  const compter = (etat: EtatAgent) => agents.filter((a) => a.etat === etat).length;

  return (
    <>
      <Entete
        eyebrow="Agents IA"
        titre="Cinq agents pour lire vos chiffres"
        sous="Des règles fixes, sans supposition : chaque agent cite ses preuves et propose une action. Il ne publie rien à votre place."
      />
      {liste.length > 0 && <ChoixPage liste={liste} code={code} onChoisir={choisir} />}
      {pages.erreur && <Erreur texte={pages.erreur} />}
      {expert.erreur && <Erreur texte={expert.erreur} />}

      {!pages.donnees && !pages.erreur ? (
        <Chargement n={3} />
      ) : liste.length === 0 ? (
        <Vide titre="Aucune page configurée">Ajoutez une page dans Réglages pour activer les agents.</Vide>
      ) : !d ? (
        expert.erreur ? null : <Chargement n={3} />
      ) : (
        <>
          <div className="agents-bilan" aria-label="Bilan des agents">
            {ORDRE.map((etat) => (
              <div key={etat} className={`agents-bilan-case etat-${etat}`}>
                <strong>{compter(etat)}</strong>
                <span>{LIBELLES[etat]}</span>
              </div>
            ))}
          </div>

          <div className="agents-grille">
            {agents.map((a) => {
              const Icone = ICONES[a.id];
              return (
                <article key={a.id} className={`agent etat-${a.etat}`} aria-labelledby={`agent-${a.id}`}>
                  <header className="agent-tete">
                    <span className="agent-icone">
                      <Icone aria-hidden="true" />
                    </span>
                    <div className="agent-titre">
                      <h3 id={`agent-${a.id}`}>{a.nom}</h3>
                      <p>{a.mission}</p>
                    </div>
                    <span className="agent-etat">{LIBELLES[a.etat]}</span>
                  </header>

                  <p className="agent-constat">{a.constat}</p>

                  {a.preuves.length > 0 && (
                    <dl className="agent-preuves">
                      {a.preuves.map((p) => (
                        <div key={p.libelle}>
                          <dt>{p.libelle}</dt>
                          <dd>{p.valeur}</dd>
                        </div>
                      ))}
                    </dl>
                  )}

                  {a.action && (
                    <p className="agent-action">
                      <strong>Action : </strong>
                      {a.action}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
