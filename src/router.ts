import { createRouter, createWebHistory } from 'vue-router'
import HomeView from './views/HomeView.vue'
import SongsView from './views/SongsView.vue'
import AlbumsView from './views/AlbumsView.vue'
import AlbumView from './views/AlbumView.vue'
import ArtistsView from './views/ArtistsView.vue'
import ArtistView from './views/ArtistView.vue'
import PlaylistView from './views/PlaylistView.vue'
import FavoritesView from './views/FavoritesView.vue'
import MyPlaylistView from './views/MyPlaylistView.vue'
import SearchView from './views/SearchView.vue'
import ExploreView from './views/ExploreView.vue'
import NowPlayingView from './views/NowPlayingView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/songs', name: 'songs', component: SongsView },
    { path: '/albums', name: 'albums', component: AlbumsView },
    { path: '/albums/:id', name: 'album', component: AlbumView },
    { path: '/artists', name: 'artists', component: ArtistsView },
    { path: '/artists/:id', name: 'artist', component: ArtistView },
    { path: '/playlists/:id', name: 'playlist', component: PlaylistView },
    { path: '/favorites', name: 'favorites', component: FavoritesView },
    { path: '/my/:id', name: 'my-playlist', component: MyPlaylistView },
    { path: '/search', name: 'search', component: SearchView },
    { path: '/explore', name: 'explore', component: ExploreView },
    { path: '/now', name: 'now', component: NowPlayingView },
    {
      path: '/admin',
      component: () => import('./views/admin/AdminView.vue'),
      children: [
        { path: '', redirect: '/admin/songs' },
        {
          path: 'songs',
          name: 'admin-songs',
          component: () => import('./views/admin/AdminSongs.vue'),
        },
        {
          path: 'upload',
          name: 'admin-upload',
          component: () => import('./views/admin/AdminUpload.vue'),
        },
        {
          path: 'import',
          name: 'admin-import',
          component: () => import('./views/admin/AdminImport.vue'),
        },
        {
          path: 'playlists',
          name: 'admin-playlists',
          component: () => import('./views/admin/AdminPlaylists.vue'),
        },
        {
          path: 'settings',
          name: 'admin-settings',
          component: () => import('./views/admin/AdminSettings.vue'),
        },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior(_to, _from, savedPosition) {
    if (savedPosition) return savedPosition
    return { top: 0 }
  },
})

export default router