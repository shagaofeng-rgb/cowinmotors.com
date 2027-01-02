import type { Metadata } from "next";
import { ArrowUpRight } from "lucide-react";
import { EditorialArticle, EditorialDate } from "@/components/Editorial";
import { ProductCard } from "@/components/ProductCard";
import { findProduct } from "@/lib/products";
import { notFound } from "next/navigation";
import { breadcrumbJsonLd, newsJsonLd } from "@/lib/news";
import { readPublicNewsArticle, readPublicNewsPage } from "@/lib/public-editorial";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const article = await readPublicNewsArticle(slug);
  if (!article) return {};
  return {
    title: article.seoTitle || article.title,
    description: article.seoDescription || article.excerpt,
    alternates: { canonical: `/news/${article.slug}` },
    openGraph: {
      title: article.title,
      description: article.excerpt,
      type: "article",
      url: article.canonicalUrl,
      images: [{ url: article.coverImageUrl, width: article.coverImageWidth || 1400, height: article.coverImageHeight || 900, alt: article.coverImageAlt }],
      publishedTime: article.publishedAt,
      modifiedTime: article.updatedAt,
    },
    twitter: {
      card: "summary_large_image",
      title: article.title,
      description: article.excerpt,
      images: [article.coverImageUrl],
    },
    robots: article.indexable ? undefined : { index: false, follow: true },
  };
}

export default async function NewsDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const article = await readPublicNewsArticle(slug);
  if (!article) notFound();
  const related = (await readPublicNewsPage({ limit: 4 })).filter((item) => item.slug !== article.slug).slice(0, 3);
  const paragraphs = article.content.split(/\n{2,}/).map((item) => item.trim()).filter(Boolean);
  const relation = article.products[0];
  const relatedPart = relation && findProduct(relation.productId);

  return (
    <EditorialArticle section="news" article={article} related={related} creditUrl={article.coverImagePageUrl}>
      {article.keyTakeaways.length > 0 && <aside className="cm-takeaways"><h2>Key takeaways</h2><ul>{article.keyTakeaways.map((item, index) => <li key={index}>{item}</li>)}</ul></aside>}
      {paragraphs.map((paragraph, index) => ["audi-a4-led-headlamp-fault-stock-order", "cayenne-headlamp-missing-part-label", "bmw-e70-xenon-glare-headlight-aim", "audi-a4-headlight-assembly-parts-included", "audi-a3-matrix-sequential-headlight-overlap", "headlight-conversion-front-rear-photos", "audi-a3-headlight-orders-per-selling-day", "headlight-conversion-enquiries-parts-demand", "customer-pay-headlight-estimate-pair-or-single", "sequential-turn-signal-adaptive-headlight", "audi-a3-headlamp-build-date", "audi-a5-headlamp-bracket-estimate", "automotive-lighting-sample-approval", "audi-a4-headlamp-box-contents-repair", "mot-lighting-data-headlamp-fitment", "audi-a4-headlight-stock-demand"].includes(article.slug) && paragraph.startsWith("## ") ? <h2 key={index}>{paragraph.slice(3)}</h2> : <p key={index}>{paragraph}</p>)}
      {article.slug === "audi-a4-headlight-stock-demand" && <a className="cm-text-link" href="/product/audi-a4-audi-a4-led-drl-headlight-assembly-2017-2019-b83111">View the Audi A4 headlight assembly</a>}
      {article.slug === "audi-a4-headlamp-box-contents-repair" && <a className="cm-text-link" href="/product/audi-a4-audi-a4-led-sequential-turn-signal-drl-headlight-assembly-2020-2024-df1509">View the Audi A4 headlight assembly</a>}
      {article.slug === "automotive-lighting-sample-approval" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-matrix-sequential-turn-signal-drl-headlight-assembly-2017-2020-81fb64">View the Audi A3 matrix headlight assembly</a>}
      {article.slug === "audi-a5-headlamp-bracket-estimate" && <a className="cm-text-link" href="/product/audi-a5-audi-a5-led-sequential-turn-signal-headlight-assembly-2012-2016-d64434">View the Audi A5 LED headlight assembly</a>}
      {article.slug === "audi-a3-headlamp-build-date" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-matrix-sequential-turn-signal-drl-headlight-assembly-2017-2020-81fb64">View the 2017–2020 Audi A3 matrix headlight assembly</a>}
      {article.slug === "sequential-turn-signal-adaptive-headlight" && <a className="cm-text-link" href="/product/audi-a5-audi-a5-led-sequential-turn-signal-headlight-assembly-2012-2016-d64434">View the 2012–2016 Audi A5 LED headlight assembly</a>}
      {article.slug === "customer-pay-headlight-estimate-pair-or-single" && <a className="cm-text-link" href="/product/audi-a4-audi-a4-led-drl-headlight-assembly-2017-2019-b83111">View the 2017–2019 Audi A4 LED DRL headlight assembly</a>}
      {article.slug === "headlight-conversion-enquiries-parts-demand" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-led-drl-facelift-conversion-headlight-assembly-2013-2016-7a4cb2">View the 2013–2016 Audi A3 LED DRL conversion headlight assembly</a>}
      {article.slug === "audi-a3-headlight-orders-per-selling-day" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-led-drl-facelift-conversion-headlight-assembly-2013-2016-7a4cb2">View the 2013–2016 Audi A3 LED DRL conversion headlight assembly</a>}
      {article.slug === "headlight-conversion-front-rear-photos" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-led-drl-facelift-conversion-headlight-assembly-2013-2016-7a4cb2">View the 2013–2016 Audi A3 LED DRL conversion headlight assembly</a>}
      {article.slug === "headlight-conversion-front-rear-photos" && <a style={{display:"inline-flex",alignItems:"center",justifyContent:"center",maxWidth:"100%",minHeight:44,margin:"14px 0",padding:"10px 16px",borderRadius:6,background:"#104866",color:"#fff",fontWeight:600,lineHeight:1.45,textAlign:"center",whiteSpace:"normal",textDecoration:"none"}} href={"/product/audi-a3-audi-a3-led-drl-facelift-conversion-headlight-assembly-2013-2016-7a4cb2#product-inquiry"}>{"Check fitment and request a quote"}</a>}
      {article.slug === "audi-a3-matrix-sequential-headlight-overlap" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-matrix-sequential-turn-signal-drl-headlight-assembly-2017-2020-81fb64">View the 2017–2020 Audi A3 matrix headlight assembly</a>}
      {article.slug === "audi-a3-matrix-sequential-headlight-overlap" && <a style={{display:"inline-flex",alignItems:"center",justifyContent:"center",maxWidth:"100%",minHeight:44,margin:"14px 0",padding:"10px 16px",borderRadius:6,background:"#104866",color:"#fff",fontWeight:600,lineHeight:1.45,textAlign:"center",whiteSpace:"normal",textDecoration:"none"}} href={"/product/audi-a3-audi-a3-matrix-sequential-turn-signal-drl-headlight-assembly-2017-2020-81fb64#product-inquiry"}>{"Check the lamp specification"}</a>}
      {article.slug === "audi-a4-headlight-assembly-parts-included" && <a className="cm-text-link" href="/product/audi-a4-audi-a4-drl-rs-style-headlight-assembly-2008-2012-52e5a7">View the 2008–2012 Audi A4 RS style headlight assembly</a>}
      {article.slug === "audi-a4-headlight-assembly-parts-included" && <a style={{display:"inline-flex",alignItems:"center",justifyContent:"center",maxWidth:"100%",minHeight:44,margin:"14px 0",padding:"10px 16px",borderRadius:6,background:"#104866",color:"#fff",fontWeight:600,lineHeight:1.45,textAlign:"center",whiteSpace:"normal",textDecoration:"none"}} href={"/product/audi-a4-audi-a4-drl-rs-style-headlight-assembly-2008-2012-52e5a7#product-inquiry"}>{"Check what the A4 lamp includes"}</a>}
      {article.slug === "bmw-e70-xenon-glare-headlight-aim" && <a className="cm-text-link" href="/product/bmw-e70-bmw-e70-xenon-headlight-assembly-2011-2013-6311-7240-787-731b76">View the BMW E70 xenon headlight assembly</a>}
      {article.slug === "bmw-e70-xenon-glare-headlight-aim" && <a style={{display:"inline-flex",alignItems:"center",justifyContent:"center",maxWidth:"100%",minHeight:44,margin:"14px 0",padding:"10px 16px",borderRadius:6,background:"#104866",color:"#fff",fontWeight:600,lineHeight:1.45,textAlign:"center",whiteSpace:"normal",textDecoration:"none"}} href={"/product/bmw-e70-bmw-e70-xenon-headlight-assembly-2011-2013-6311-7240-787-731b76#product-inquiry"}>{"Check BMW E70 lamp fitment"}</a>}
      {article.slug === "cayenne-headlamp-missing-part-label" && <a className="cm-text-link" href="/product/porsche-cayenne-porsche-cayenne-headlight-assembly-2011-2014-958-1-2015-2017-958-2-25-sjc-">View the Cayenne headlamp options</a>}
      {article.slug === "cayenne-headlamp-missing-part-label" && <a style={{display:"inline-flex",alignItems:"center",justifyContent:"center",maxWidth:"100%",minHeight:44,margin:"14px 0",padding:"10px 16px",borderRadius:6,background:"#104866",color:"#fff",fontWeight:600,lineHeight:1.45,textAlign:"center",whiteSpace:"normal",textDecoration:"none"}} href={"/product/porsche-cayenne-porsche-cayenne-headlight-assembly-2011-2014-958-1-2015-2017-958-2-25-sjc-#product-inquiry"}>{"Check Cayenne headlamp fitment"}</a>}
      {article.slug === "audi-a4-led-headlamp-fault-stock-order" && <a className="cm-text-link" href="/product/audi-a4-audi-a4-led-sequential-turn-signal-drl-headlight-assembly-2020-2024-df1509">View the Audi A4 headlamp specifications</a>}
      {article.slug === "audi-a4-led-headlamp-fault-stock-order" && <a style={{display:"inline-flex",alignItems:"center",justifyContent:"center",maxWidth:"100%",minHeight:44,margin:"14px 0",padding:"10px 16px",borderRadius:6,background:"#104866",color:"#fff",fontWeight:600,lineHeight:1.45,textAlign:"center",whiteSpace:"normal",textDecoration:"none"}} href={"/product/audi-a4-audi-a4-led-sequential-turn-signal-drl-headlight-assembly-2020-2024-df1509#product-inquiry"}>{"Check A4 headlamp fitment"}</a>}
      {article.slug === "mot-lighting-data-headlamp-fitment" && <a className="cm-text-link" href="/product/audi-a3-audi-a3-led-drl-facelift-conversion-headlight-assembly-2013-2016-7a4cb2">View the 2013–2016 Audi A3 headlamp assembly</a>}
      <section className="cm-article-source">
        <h2>Sources &amp; editorial notes</h2>
        {article.canonicalSourceUrl ? (
          <>
            <dl>
              <div><dt>Original title</dt><dd>{article.sourceTitle}</dd></div>
              <div><dt>Publisher</dt><dd>{article.sourcePublisher}</dd></div>
              {article.sourceAuthor && <div><dt>Author</dt><dd>{article.sourceAuthor}</dd></div>}
              {article.sourcePublishedAt && <div><dt>Published</dt><dd><EditorialDate value={article.sourcePublishedAt} /></dd></div>}
            </dl>
            <a className="cm-text-link" href={article.canonicalSourceUrl} target="_blank" rel="noreferrer">Read original source <ArrowUpRight size={17} aria-hidden="true" /></a>
            <p>This page is an independent editorial summary and analysis. Original reporting remains the property of the original publisher.</p>
          </>
        ) : <p>This is Cowinmotors original editorial content. It was manually reviewed before publication.</p>}
        {article.editorialNote && <p>{article.editorialNote}</p>}
      </section>
      {relatedPart && <section className="cm-article-product"><h2>Related catalog part</h2>{relation.relationshipReason && <p>{relation.relationshipReason}</p>}<ProductCard product={relatedPart} /></section>}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(newsJsonLd(article)).replace(/</g, "\\u003c") }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd(article)).replace(/</g, "\\u003c") }} />
    </EditorialArticle>
  );
}
