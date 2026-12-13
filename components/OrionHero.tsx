import Link from "next/link";

type OrionHeroProps = {
  description: string;
  primaryHref: string;
  primaryLabel: string;
  secondaryHref?: string;
  secondaryLabel?: string;
  statusLabel: string;
  metaLabel: string;
  note: string;
  details?: string;
};

export default function OrionHero({ description, primaryHref, primaryLabel, secondaryHref, secondaryLabel, statusLabel, metaLabel, note, details }: OrionHeroProps) {
  return (
    <section className="page-container orion-hero">
      <div className="orion-hero__content">
        <span className="eyebrow">Um universo de sabores</span>
        <h1>Felicidade em cada colherada.</h1>
        <p>{description}</p>
        <div className="home-actions">
          <Link className="btn btn--primary" href={primaryHref}>{primaryLabel}</Link>
          {secondaryHref && secondaryLabel ? <Link className="btn btn--secondary" href={secondaryHref}>{secondaryLabel}</Link> : null}
        </div>
        {details ? <p className="orion-hero__details">{details}</p> : null}
      </div>
      <div className="orion-hero__visual" aria-label="Experiência Açaí Órion">
        <div className="unit-banner">
          <div className="unit-banner__glow" aria-hidden="true" />
          <div className="unit-banner__stars" aria-hidden="true">
            <span className="unit-star unit-star--a" />
            <span className="unit-star unit-star--b" />
            <span className="unit-star unit-star--c" />
            <span className="unit-star unit-star--d" />
            <span className="unit-star unit-star--e" />
          </div>
          <svg className="unit-banner__constellation" viewBox="0 0 360 260" role="img" aria-label="Constelação de Órion">
            <g className="unit-constellation__lines">
              <path d="M76 56 162 91 232 66 274 128 214 174 156 142 103 198" />
              <path d="M162 91 156 142 214 174" />
            </g>
            <g className="unit-constellation__stars">
              <circle cx="76" cy="56" r="5" /><circle cx="162" cy="91" r="4" /><circle cx="232" cy="66" r="6" />
              <circle cx="274" cy="128" r="4" /><circle cx="214" cy="174" r="5" /><circle cx="156" cy="142" r="3.5" /><circle cx="103" cy="198" r="4" />
            </g>
          </svg>
          <div className="unit-banner__content">
            <span className="unit-banner__kicker">Açaí Órion · {statusLabel}</span>
            <strong>Seu sabor. Suas regras.</strong>
            <span>{note}</span>
          </div>
          <div className="unit-banner__badges">
            <span className="unit-banner__badge">{statusLabel}</span>
            <span className="unit-banner__badge">{metaLabel}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
