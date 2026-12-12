<script setup lang="ts">
import { Compass, Heart, Home, Search } from '@lucide/vue'
</script>

<template>
  <nav class="mobile-nav">
    <RouterLink to="/">
      <Home :size="19" />
      <span>首页</span>
    </RouterLink>
    <RouterLink to="/search">
      <Search :size="19" />
      <span>搜索</span>
    </RouterLink>
    <RouterLink to="/explore">
      <Compass :size="19" />
      <span>探索</span>
    </RouterLink>
    <RouterLink to="/favorites">
      <Heart :size="19" />
      <span>我的</span>
    </RouterLink>
  </nav>
</template>