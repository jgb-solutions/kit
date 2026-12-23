<script lang="ts">
  declare const FIELD: string
  let { data }: { data: Record<string, { text: string }> } = $props()
</script>

<!-- The old build reads `title`, which the new build's answers don't have. -->
<h1>{data[FIELD]!.text}</h1>
