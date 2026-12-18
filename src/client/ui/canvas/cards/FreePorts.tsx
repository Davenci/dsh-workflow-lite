/** 卡片四边的自由连线起点；手势由画布统一处理。 */
import { useContext } from 'react'
import { FreeConnectionContext } from '../hooks/useFreeConnection.tsx'
import css from './freePorts.module.css'

export function FreePorts({ id }: { id: string }): React.JSX.Element | null {
  const connection = useContext(FreeConnectionContext)
  if (connection === null) return null
  return (
    <span className={css.ports}>
      {(['top', 'right', 'bottom', 'left'] as const).map((side) => (
        <span
          key={side}
          className={`${css.port} ${css[side]} nodrag nopan`}
          aria-hidden="true"
          data-free-port={side}
          onClick={(event) => {
            event.preventDefault()
            event.stopPropagation()
          }}
          onPointerDown={(event) => connection.start(event, id)}
        />
      ))}
    </span>
  )
}
