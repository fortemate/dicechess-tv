import { Image as WebImage } from 'react-native-web';
export * from './react-native';

// Portrait.tsx uses Vega file URLs. Bundle only the five in-game characters
// with Vite's relative asset URLs, leaving the diagnostic bench unchanged.
const portraits = import.meta.glob<string>(
  '../../../native/portraits/{rolly,grabby,rampage,cat,thinkle}-{badge-128,card-336}.png',
  { eager: true, query: '?url', import: 'default' },
);

export function Image({
  source,
  ...rest
}: { source: { uri: string } } & React.ComponentProps<typeof WebImage>) {
  const name = source.uri.split('/').pop();
  const url = portraits[`../../../native/portraits/${name}`];
  return <WebImage {...rest} source={url ? { uri: url } : source} />;
}
