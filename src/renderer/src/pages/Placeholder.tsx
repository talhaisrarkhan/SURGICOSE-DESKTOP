import { PageHead } from "../components/Layout";

/** Screens not built yet show which milestone brings them. */
export function Placeholder({ title, milestone }: { title: string; milestone: number }) {
  return (
    <>
      <PageHead title={title} />
      <section className="card">
        <div className="card-body pt-5">
          <p className="note">This screen arrives in milestone {milestone}.</p>
        </div>
      </section>
    </>
  );
}
