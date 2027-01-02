// Mon coach : note un brouillon avant publication selon des règles visibles, puis rappelle
// le plan de la semaine, calculé à partir des chiffres réels de la page.
import { useMemo, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, Circle, Clock, Sparkles, TrendingUp, type LucideIcon } from 'lucide-react';
import { ChoixPage, useChoixPage } from '../expert/ChoixPage';
import type { ExpertDonnees } from '../expert/types';
import { evaluerBrouillon, libelleCreneau, planDeLaSemaine, type EtatPlan, type IdPlan } from '../lib/coach';
import { Chargement, Entete, Erreur, Vide, useDonnees } from '../ui';

const ICONES: Record<IdPlan, LucideIcon> = {
  abonnes: TrendingUp,
  regularite: CalendarDays,
  creneaux: Clock,
  format: Sparkles,
};

const LIBELLES_ETAT: Record<EtatPlan, string> = {
  ok: 'Bon',
  a_faire: 'À faire',
  indisponible: 'Donnée indisponible',
  a_completer: 'À compléter',
};

const CIRCONFERENCE = 2 * Math.PI * 52;

/** Première ligne d’une publication, raccourcie : elle sert de point de départ. */
const premiereLigne = (texte: string) => (texte.trim().split('\n')[0] ?? '').trim().slice(0, 90);

export default function Coach() {
  const { liste, code, pages, choisir } = useChoixPage();
  const expert = useDonnees<ExpertDonnees>(code ? `/pages/${encodeURIComponent(code)}/expert` : null);
  const d = expert.donnees;
  const [texte, setTexte] = useState('');
  const [format, setFormat] = useState('');
  const [creneauCle, setCreneauCle] = useState('');

  // Formats classés comme le Programme : par médiane, avec au moins 8 publications mesurées.
  const formats = useMemo(
    () =>
      d ? d.formats.filter((f) => f.scoreMedian !== null && f.publications >= 8).sort((a, b) => (b.scoreMedian ?? 0) - (a.scoreMedian ?? 0)) : [],
    [d],
  );
  // Bons créneaux : les heures du Programme de la semaine, tous les jours ; sinon le détail jour et heure de l'analyse.
  const meilleurs = useMemo(() => {
    if (!d) return [];
    const heures = d.programme?.heures ?? [];
    if (heures.length > 0) {
      return ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'].flatMap((jour) => heures.map((heure) => ({ jour, heure })));
    }
    return d.creneaux.meilleurs.map(({ jour, heure }) => ({ jour, heure }));
  }, [d]);
  const creneaux = useMemo(
    () =>
      d
        ? d.creneaux.heatmap
            .flat()
            .filter((c) => c.publications > 0)
            .sort((a, b) => (b.scoreMoyen ?? -1) - (a.scoreMoyen ?? -1))
        : [],
    [d],
  );
  const creneauChoisi = creneaux.find((c) => `${c.jour}|${c.heure}` === creneauCle);

  const evaluation = evaluerBrouillon(
    {
      texte,
      format: format || null,
      creneau: creneauChoisi ? { jour: creneauChoisi.jour, heure: creneauChoisi.heure } : null,
    },
    {
      meilleursCreneaux: meilleurs,
      formats: formats.map((f) => f.format),
      // Même règle que le Programme : un format ne se détache qu'avec 20 % d'écart.
      formatsEnTete: formats.filter((f) => (f.scoreMedian ?? 0) >= (formats[0]?.scoreMedian ?? 0) / 1.2).map((f) => f.format),
      reelsAuProgramme: d?.programme?.reels ?? 0,
    },
  );

  const plan = d
    ? planDeLaSemaine({
        objectif: d.objectif,
        meilleursCreneaux: meilleurs,
        formats: formats.map((f) => ({ format: f.format, publications: f.publications })),
        programme: d.programme ?? null,
        publicationsParJour: d.series.publicationsParJour.map((j) => ({ jour: j.jour, publications: j.publications })),
      })
    : [];

  const note = evaluation.note;
  const teinte = note === null || note >= 70 ? 'haut' : note >= 40 ? 'moyen' : 'bas';
  const decalage = CIRCONFERENCE * (1 - (note ?? 0) / 100);

  return (
    <>
      <Entete
        eyebrow="Mon coach"
        titre="Préparez votre publication avant de la publier"
        sous="Rédigez le brouillon, choisissez le format et le moment : le coach le note sur 100 selon des règles visibles, puis rappelle ce qui fonctionne sur cette page."
      />
      {liste.length > 0 && <ChoixPage liste={liste} code={code} onChoisir={choisir} />}
      {pages.erreur && <Erreur texte={pages.erreur} />}
      {expert.erreur && <Erreur texte={expert.erreur} />}

      {!pages.donnees && !pages.erreur ? (
        <Chargement n={2} />
      ) : liste.length === 0 ? (
        <Vide titre="Aucune page configurée">Ajoutez une page dans Réglages pour utiliser le coach.</Vide>
      ) : !d ? (
        expert.erreur ? null : <Chargement n={2} />
      ) : (
        <>
          <div className="coach">
            <section className="carte coach-redaction" aria-label="Brouillon">
              <label className="champ">
                <span className="champ-etiquette">Votre brouillon</span>
                <textarea
                  value={texte}
                  onChange={(e) => setTexte(e.target.value)}
                  placeholder="Une première ligne claire, le message, puis une question ou un appel à l’action."
                  maxLength={4000}
                  rows={9}
                />
              </label>

              <div className="coach-options">
                <label className="champ">
                  <span className="champ-etiquette">Format</span>
                  <select value={format} onChange={(e) => setFormat(e.target.value)}>
                    <option value="">Non précisé</option>
                    {d.formats.map((f) => (
                      <option key={f.format} value={f.format}>
                        {f.format}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="champ">
                  <span className="champ-etiquette">Moment de publication</span>
                  <select value={creneauCle} onChange={(e) => setCreneauCle(e.target.value)}>
                    <option value="">Non précisé</option>
                    {creneaux.map((c) => (
                      <option key={`${c.jour}|${c.heure}`} value={`${c.jour}|${c.heure}`}>
                        {libelleCreneau(c)} · {c.publications} pub.
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="coach-compteurs" aria-live="polite">
                <span><strong>{evaluation.caracteres}</strong> caractères</span>
                <span><strong>{evaluation.lignes}</strong> lignes</span>
                <span><strong>{evaluation.emojis}</strong> emojis</span>
                <span><strong>{evaluation.motsCles}</strong> mots-clés</span>
              </div>

              {d.top.length > 0 && (
                <div className="inspi">
                  <p className="champ-etiquette">Partir d’une publication qui a marché</p>
                  <div className="inspi-liste">
                    {d.top.slice(0, 3).map((t) => {
                      const debut = premiereLigne(t.publication.texte);
                      return (
                        <button
                          key={t.publication.id}
                          type="button"
                          className="chip"
                          disabled={!debut}
                          onClick={() => setTexte(debut)}
                        >
                          #{t.rang} · {debut || 'Publication sans texte'}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            <aside className="carte coach-note" aria-label="Note du brouillon">
              {note === null ? (
                <p className="discret">
                  Écrivez votre brouillon pour obtenir une note. Le coach vérifie la longueur, la première ligne, l’appel à
                  l’action, la question et l’aération.
                </p>
              ) : (
                <>
                  <div className="jauge">
                    <svg viewBox="0 0 120 120" className="jauge-svg" aria-hidden="true">
                      <circle cx="60" cy="60" r="52" className="jauge-fond" />
                      <circle
                        cx="60"
                        cy="60"
                        r="52"
                        className={`jauge-arc ${teinte}`}
                        strokeDasharray={CIRCONFERENCE}
                        strokeDashoffset={decalage}
                        transform="rotate(-90 60 60)"
                      />
                    </svg>
                    <div className="jauge-valeur" role="img" aria-label={`Note : ${note} sur 100`}>
                      <strong>{note}</strong>
                      <span>sur 100</span>
                    </div>
                  </div>

                  <ul className="criteres">
                    {evaluation.criteres.map((c) => {
                      const complet = c.obtenu === c.points;
                      const etat = complet ? 'fait' : c.obtenu > 0 ? 'partiel' : 'manque';
                      return (
                        <li key={c.id} className={etat}>
                          {complet ? <CheckCircle2 aria-hidden="true" /> : <Circle aria-hidden="true" />}
                          <div>
                            <strong>{c.libelle}</strong> <span className="discret">{c.obtenu}/{c.points}</span>
                            {!complet && <p>{c.conseil}</p>}
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  {evaluation.avertissements.map((a) => (
                    <p key={a} className="avertissement">
                      <AlertTriangle aria-hidden="true" />
                      <span>{a}</span>
                    </p>
                  ))}
                </>
              )}
            </aside>
          </div>

          <section className="plan" aria-labelledby="plan-titre">
            <div className="section-entete">
              <div>
                <h2 id="plan-titre">Plan de la semaine</h2>
                <p className="discret">
                  Calculé à partir des chiffres de la page. Une donnée absente reste indisponible, jamais remplacée par 0.
                </p>
              </div>
            </div>
            <div className="plan-grille">
              {plan.map((e) => {
                const Icone = ICONES[e.id];
                return (
                  <article key={e.id} className={`plan-carte etat-${e.etat}`}>
                    <span className="plan-icone">
                      <Icone aria-hidden="true" />
                    </span>
                    <span className="plan-etat">{LIBELLES_ETAT[e.etat]}</span>
                    <h3>{e.titre}</h3>
                    <p>{e.detail}</p>
                  </article>
                );
              })}
            </div>
          </section>
        </>
      )}
    </>
  );
}
