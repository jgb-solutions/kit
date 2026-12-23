declare const BUILD: string
declare const FIELD: string
export const load = ({ params }: { params: { id: string } }) => ({ [FIELD]: { text: `Song ${params.id}, from ${BUILD}` } })
