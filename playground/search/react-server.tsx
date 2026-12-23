import { renderToString } from 'react-dom/server'
import { ReactPage, type PageProps } from './ReactPage'

export const renderReact = (props: PageProps) => renderToString(<ReactPage {...props} />)
