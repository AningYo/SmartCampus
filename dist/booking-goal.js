// A plan is a read result. None of these helpers creates a write request/key.
export function goalAsHomePlan(planning, previous = {}) {
  const goal=planning.constraints||{},primary=planning.primary;
  const fields={date:goal.date||'',resource_kind:goal.resource_kind||'',day_part:goal.day_parts?.length===1?goal.day_parts[0]:''};
  if(goal.resource_id)fields.resource_id=goal.resource_id;
  if(goal.start_at)fields.start_at=goal.start_at;
  if(goal.floor)fields.floor=String(goal.floor);
  if(goal.capacity)fields.capacity=String(goal.capacity);
  if(primary)Object.assign(fields,{date:primary.date,resource_kind:primary.kind,resource_id:primary.resource_id,start_at:primary.start_at,end_at:primary.end_at,requested_start_at:primary.start_at});
  return {...previous,intent:'booking',action:'correct',scope:'detail',status:'needs_review',fields,
    field_sources:primary?.field_sources||{},missing_fields:[],uncertain_fields:[],message_codes:[],
    recommendations:primary?[primary,...(planning.alternatives||[])]:planning.alternatives||[],planning};
}

export function goalChoice(planning, row) {
  // The button describes a complete venue+time proposal. Clicking explicitly
  // adopts that complete choice, including any labeled conflict relaxation.
  return {...planning.constraints,resource_kind:row.kind,resource_id:row.resource_id,date:row.date,start_at:row.start_at};
}

export function goalDate(planning, date, localTime) {
  const goal={...planning.constraints,date};
  for(const name of ['start_at','after_start_at','before_start_at'])if(goal[name])goal[name]=`${date}T${localTime(goal[name])}:00+08:00`;
  return goal;
}
