// Demo 模式布景：与写实版共用程序化布局（layout.ts），换成第一版的风格化材质
import { City as CityBase } from '../City'

export function City({ level = 0 }: { level?: number }) {
  return <CityBase level={level} demo />
}
