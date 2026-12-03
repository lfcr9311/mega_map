import type { ReactNode } from "react"

export function SectionCard(props: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h2 className="section-title">{props.title}</h2>
      {props.children}
    </section>
  )
}
