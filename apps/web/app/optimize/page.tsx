import { Studio } from '../../components/studio';
export default function Optimize() {
  return (
    <Studio
      instantPatchEnabled={
        process.env.INSTANT_PATCH_ENABLED === 'true' &&
        Boolean(process.env.TIKQUICK_API_KEY)
      }
    />
  );
}
