// Programme de la semaine : pour la page choisie, du lundi au dimanche, l'heure, le format et le sujet à refaire,
// calculés sur ses propres résultats. Chaque créneau dit pourquoi. Le programme se copie pour être collé ailleurs.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { A_COMPLETER } from '../api';
import { ChoixPage, useChoixPage } from '../expert/ChoixPage';
import { Chargement, Entete, Erreur, Vide, palette, useDonnees } from '../ui';
import './programme.css';

type Format = 'reel' | 'collaboration' | 'album' | 'photo';
type Creneau = {
  jour: string; jourNom: string; heure: number | null; horaire: 'fixe' | 'libre' | 'a_completer'; format: Format; sujet: string; pourquoi: string;
  inspiration: { accroche: string; score: number; partages: number | null; lien: string | null } | null;
};
type Reponse = {
  page: { code: string; nom: string };
  verdict: string;
  programme: {
    lundi: string; dimanche: string; total: number; reels: number; albums: number; photos: number;
    abonnesSemaine: number | null; creneaux: Creneau[]; reperes: string[]; manques: string[];
  };
};

const FORMAT: Record<Format, string> = { reel: 'Reel', collaboration: 'Reel en collaboration', album: 'Album', photo: 'Photo' };
const fmt = (v: number) => v.toLocaleString('fr-FR');
/** Titre de colonne : le mois est déjà dans l'en-tête de la semaine. */
const jourTitre = (jour: string) => new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', timeZone: 'UTC' });
const jourLong = (jour: string) => new Date(`${jour}T00:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
const heureTexte = (c: Pick<Creneau, 'heure' | 'horaire'>) => (c.heure !== null ? `${c.heure} h` : c.horaire === 'libre' ? 'Heure libre' : `Heure ${A_COMPLETER.toLowerCase()}`);
const majuscule = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
/** « du 4 au 10 janvier 2027 », ou « du 29 mars au 4 avril 2027 » quand la semaine change de mois. */
function periode(lundi: string, dimanche: string): string {
  const d = (j: string, o: Intl.DateTimeFormatOptions) => new Date(`${j}T00:00:00Z`).toLocaleDateString('fr-FR', { ...o, timeZone: 'UTC' });
  const memeMois = lundi.slice(0, 7) === dimanche.slice(0, 7);
  const memeAnnee = lundi.slice(0, 4) === dimanche.slice(0, 4);
  const debut = memeMois ? d(lundi, { day: 'numeric' }) : d(lundi, memeAnnee ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' });
  return `du ${debut} au ${d(dimanche, { day: 'numeric', month: 'long', year: 'numeric' })}`;
}
const lienSur = (lien: string | null) => (lien && /^https:\/\//.test(lien) ? lien : null);

/** Le programme en texte simple, pour le coller dans un message ou un planning. */
function enTexte(r: Reponse): string {
  const p = r.programme;
  const lignes = [
    `Programme ${r.page.nom} — semaine ${periode(p.lundi, p.dimanche)}`,
    `${p.total} publications : ${p.reels} Reel(s), ${p.albums} album(s), ${p.photos} photo(s)`
      + (p.abonnesSemaine !== null ? ` · objectif de la semaine : +${fmt(p.abonnesSemaine)} abonnés` : ''),
  ];
  let jour = '';
  for (const c of p.creneaux) {
    if (c.jour !== jour) { jour = c.jour; lignes.push('', majuscule(jourLong(c.jour))); }
    lignes.push(`- ${heureTexte(c)} · ${FORMAT[c.format]} · ${c.sujet}`);
  }
  return lignes.join('\n');
}

export default function ProgrammeSemaine() {
  const { pages, liste, code, choisir } = useChoixPage();
  const [params] = useSearchParams();
  useEffect(() => {
    const demandee = params.get('page');
    if (demandee) choisir(demandee);
  }, [params, choisir]);

  return (
    <div className="prog">
      <Entete
        eyebrow="Programme de la semaine"
        titre="Quoi publier, quand, et pourquoi"
        sous="Du lundi au dimanche : l’heure, le format et le sujet à refaire, calculés sur les résultats de la page (90 derniers jours). Chaque créneau dit d’où vient le conseil."
      />
      {pages.erreur && <Erreur texte={pages.erreur} />}
      {pages.donnees && liste.length === 0 && <Vide titre="Aucune page configurée">Ajoutez une page dans Réglages.</Vide>}
      {liste.length > 0 && <ChoixPage liste={liste} code={code} onChoisir={choisir} />}
      {code && <ProgrammePage key={code} code={code} />}
    </div>
  );
}

function ProgrammePage({ code }: { code: string }) {
  const { donnees: r, erreur } = useDonnees<Reponse>(`/pages/${encodeURIComponent(code)}/programme`);
  const [copie, setCopie] = useState<'repos' | 'ok' | 'echec'>('repos');
  if (erreur) return <Erreur texte={erreur} />;
  if (!r) return <Chargement n={3} />;
  const p = r.programme;
  const jours = Array.from(new Set(p.creneaux.map((c) => c.jour)));

  async function copier() {
    try { await navigator.clipboard.writeText(enTexte(r as Reponse)); setCopie('ok'); } catch { setCopie('echec'); }
    window.setTimeout(() => setCopie('repos'), 2400);
  }

  return (
    <section className="prog-page" style={palette(code)} aria-label={`Programme de ${r.page.nom}`}>
      <header className="prog-tete">
        <div>
          <h2>{r.page.nom}</h2>
          <p className="discret">Semaine {periode(p.lundi, p.dimanche)}</p>
        </div>
        <div className="prog-actions">
          <button type="button" onClick={copier}>
            {copie === 'ok' ? 'Programme copié' : copie === 'echec' ? 'Copie impossible' : 'Copier le programme'}
          </button>
          <Link className="lien-discret" to={`/cap#cap-${code}`}>Voir le cap de la page</Link>
        </div>
      </header>

      <dl className="prog-chiffres">
        <div><dt>Abonnés à gagner</dt><dd>{p.abonnesSemaine === null ? A_COMPLETER : `+${fmt(p.abonnesSemaine)}`}</dd></div>
        <div><dt>Publications</dt><dd>{p.total}</dd></div>
        <div><dt>Reels</dt><dd>{p.reels}</dd></div>
        <div><dt>Albums</dt><dd>{p.albums}</dd></div>
        <div><dt>Photos</dt><dd>{p.photos}</dd></div>
      </dl>

      {p.manques.length > 0 && (
        <ul className="prog-manques">{p.manques.map((m) => <li key={m}>{m}</li>)}</ul>
      )}

      <div className="prog-semaine">
        {jours.map((jour) => (
          <div key={jour} className="prog-jour">
            <h3 title={jourLong(jour)}>{jourTitre(jour)}</h3>
            <ol>
              {p.creneaux.filter((c) => c.jour === jour).map((c, i) => (
                <li key={`${jour}-${i}`} className={`prog-creneau f-${c.format}`}>
                  <div className="prog-creneau-tete">
                    <span className="prog-heure">{heureTexte(c)}</span>
                    <span className="prog-format">{FORMAT[c.format]}</span>
                  </div>
                  <p className="prog-sujet">{c.sujet}</p>
                  {c.inspiration && (
                    <p className="prog-inspiration">
                      Modèle : {fmt(c.inspiration.score)} réactions et commentaires
                      {c.inspiration.partages !== null && <>, {fmt(c.inspiration.partages)} partage(s)</>}
                      {lienSur(c.inspiration.lien) && (
                        <> · <a href={lienSur(c.inspiration.lien) ?? undefined} target="_blank" rel="noopener noreferrer">voir l’original</a></>
                      )}
                    </p>
                  )}
                  <details>
                    <summary>Pourquoi</summary>
                    <p>{c.pourquoi}</p>
                  </details>
                </li>
              ))}
            </ol>
          </div>
        ))}
      </div>

      <div className="prog-reperes">
        <h3>Les règles de la semaine</h3>
        <ul>{p.reperes.map((t) => <li key={t}>{t}</li>)}</ul>
      </div>
    </section>
  );
}
