import React from 'react';
import './EventBrief.css';

const checks={
  shared:['Shared wording','The two publishers use substantially the same text. Count this as one announcement.'],
  partner:['Two parties report an agreement','Both parties describe the agreement in their own words. This does not verify timing, financial terms or outcomes independently.'],
  review:['Compare the wording','The passages differ on figures or contain qualifications. Check each original before relying on the details.'],
  single:['One source','No matching partner passage was established in the monitored directories. Other reporting may exist.']
};
const lenses={
  execution:'Execution · Delays or a smaller rollout could reduce the expected benefit. Check the milestones that remain.',
  demand:'Demand · Adoption may differ from expectations. Check orders and renewals in future disclosures.',
  costs:'Costs · Upfront spending could weigh on margins. Check costs relative to new revenue.',
  supply:'Supply · Supplier capacity and delivery dates may affect availability. Check dependencies and alternative suppliers.',
  regulation:'Regulation · Check affected regions, implementation dates and compliance costs.',
  governance:'Governance · Check effective dates, responsibilities and changes to oversight.',
  unclear:'The available passages do not establish a financial effect. Look for a quantified update in the next filing.'
};
function Quote({doc,passage}){
  return <div className="eb-quote">
    <blockquote>{passage.text}</blockquote>
    <a href={doc.url} target="_blank" rel="noreferrer">{doc.publisher} · {doc.date} · Extracted paragraph {passage.paragraph} ↗</a>
  </div>;
}
export default function EventBrief({brief}){
  const [label,note]=checks[brief.check]||checks.single;
  return <div className="eb">
    <p className="eb-meta">{brief.source.paragraphs} issuer paragraphs searched · {brief.model?'DeepSeek evidence selection':'Local extraction'}</p>
    {brief.delayed&&<p role="alert">Last check delayed. This archived extract may have changed.</p>}
    <h4>What the issuer said</h4>
    <Quote doc={brief.source} passage={brief.lead}/>
    {brief.detail&&<Quote doc={brief.source} passage={brief.detail}/>}
    <h4>Source check · {label}</h4>
    <p>{note}</p>
    {brief.peer&&<Quote doc={brief.peer} passage={brief.peer}/>}
    <h4>{brief.model?'AI-selected risk to examine':'What to check'}</h4>
    <p>{lenses[brief.lens]||lenses.unclear}</p>
    <small>Source check covers the announcement only. Checks include Micron, Zipline and other issuers in this review batch. Risk prompts use a fixed checklist. Checked {new Date(brief.checked).toISOString().slice(0,16).replace('T',' ')} UTC.</small>
  </div>;
}
