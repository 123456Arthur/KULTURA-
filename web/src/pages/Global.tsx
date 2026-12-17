import { useMemo, useState } from 'react';
import { nombre, tauxEng } from '../api';
import { CartePage, type PageCarte, type ResumePage } from '../CartePage';
import { Chargement, Entete, Erreur, Kpi, Vide, depuisJours, useDonnees } from '../ui';

type Periode = 7 | 30 | 90;

type Global = {
  totaux: { pages: number; abonnes: number | null; publications: number };
  pages: { code: string; engagement: number | null; score: number | null; publications: number }[];
};

export default function Global() {
  const [jours, setJours] = useState<Periode>(30);
  const chemin = useMemo(() => `/dashboard/global?from=${encodeURIComponent(depuisJours(jours))}`, [jours]);
  const global = useDonnees<Global>(chemin);
  const pagesRes = useDonnees<PageCarte[]>('/pages');

  const erreur = global.erreur ?? pagesRes.erreur;
  const donnees = global.donnees;
  const liste = pagesRes.donnees;
  const totaux = donnees?.totaux;

  const resumes = new Map<string, ResumePage>(
    (donnees?.pages ?? []).map((g): [string, ResumePage] => [g.code, {
      engagement: g.engagement, score: g.score, publications: g.publications,
    }]),
  );
  const engagements = (donnees?.pages ?? []).map((g) => g.engagement).filter((v): v is number => v !== null);
  const engagementMoyen = engagements.length > 0 ? engagements.reduce((s, v) => s + v, 0) / engagements.length : null;

  const lignes = [...(liste ?? [])].sort((a, b) => (b.progression ?? -1) - (a.progression ?? -1));
  const avecAcces = (liste ?? []).filter((p) => p.acces_configure).length;
  const sansDonnee = totaux !== undefined && totaux.publications === 0 && totaux.abonnes === null;

  return (
    <>
      <Entete
        eyebrow="Vue d’ensemble"
        titre="Tes 7 pages, à égalité"
        sous="Comparaison par progression vers l’objectif et taux d’engagement, jamais par chiffres bruts seuls."
      />
      <div className="filtres" role="group" aria-label="Période">
        {([7, 30, 90] as Periode[]).map((j) => (
          <button key={j} type="button" className={`chip${jours === j ? ' actif' : ''}`} onClick={() => setJours(j)}>
            {j} derniers jours
          </button>
        ))}
      </div>
      {erreur && <Erreur texte={erreur} />}
      {(!donnees || !liste) && !erreur && <Chargement n={4} />}
      {donnees && totaux && liste && (
        <>
          <section className="kpis">
            <Kpi libelle="Pages suivies" valeur={String(liste.length)} detail={`${avecAcces} avec accès Meta configuré`} />
            <Kpi libelle="Abonnés, total" valeur={totaux.abonnes === null ? null : nombre(totaux.abonnes)} detail="Dernier relevé de chaque page" />
            <Kpi libelle="Publications" valeur={nombre(totaux.publications)} detail={`Sur les ${jours} derniers jours`} />
            <Kpi libelle="Engagement moyen" valeur={engagementMoyen === null ? null : tauxEng(engagementMoyen)} detail="Moyenne des 7 pages" />
          </section>
          {sansDonnee && (
            <Vide titre="La collecte n’a pas encore commencé">
              Les chiffres apparaîtront automatiquement dès qu’un token Meta est enregistré pour une page, dans Réglages.
              Rien n’est saisi à la main.
            </Vide>
          )}
          <section className="section" style={{ marginTop: sansDonnee ? 30 : 0 }}>
            <div className="section-entete">
              <h2>Comparaison des pages</h2>
              <span className="discret">Classées par progression vers l’objectif</span>
            </div>
            <div className="grille">
              {lignes.map((p) => <CartePage key={p.code} p={p} r={resumes.get(p.code)} />)}
            </div>
          </section>
        </>
      )}
    </>
  );
}
