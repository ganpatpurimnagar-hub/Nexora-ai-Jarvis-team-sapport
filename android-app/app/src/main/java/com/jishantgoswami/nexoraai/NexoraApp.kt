package com.jishantgoswami.nexoraai

import android.app.Application
import com.jishantgoswami.nexoraai.data.local.NexoraOfflineDb
import com.jishantgoswami.nexoraai.data.local.SecurityStore
import com.jishantgoswami.nexoraai.data.remote.NexoraApiClient

class NexoraApp : Application() {

    lateinit var securityStore: SecurityStore
        private set

    lateinit var offlineDb: NexoraOfflineDb
        private set

    lateinit var apiClient: NexoraApiClient
        private set

    override fun onCreate() {
        super.onCreate()
        securityStore = SecurityStore(this)
        offlineDb = NexoraOfflineDb(this)
        apiClient = NexoraApiClient(
            baseUrlProvider = { securityStore.getBackendUrl() },
            apiTokenProvider = { securityStore.getApiToken() }
        )
    }
}
