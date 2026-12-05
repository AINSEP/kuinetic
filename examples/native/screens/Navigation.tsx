import type { EffectName } from 'kuinetic/native'
import { useRef, useState } from 'react'
import type { ComponentRef } from 'react'
import { AccessibilityInfo, Pressable, StyleSheet, Text, View } from 'react-native'
import type { ScrollView } from 'react-native'
import { Kui } from 'kuinetic/native'

export const title = 'Navigation'

const openingPresets = ['fade-open', 'pop-open', 'scale-open', 'drop-open', 'slide-open-up', 'slide-open-down']

export default function Navigation({ preset: selected }: Readonly<{ preset?: EffectName }>) {
  const [drawer, setDrawer] = useState(false)
  const [menu, setMenu] = useState(selected === "menu-stagger-open")
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null)
  const opener = useRef<ComponentRef<typeof View>>(null)
  const drawerTitle = useRef<ComponentRef<typeof View>>(null)
  return (
    <Kui.ScrollView ref={scroll} stickyHeaderIndices={[0]} style={styles.scroll}>
      <View pointerEvents="box-none">
        <Kui fx={selected === "header-shrink" ? selected : "header-hide-on-scroll"} style={styles.header}>
          <Text accessibilityRole="header">Navigation</Text>
        </Kui>
        <Kui.Pressable fx="back-to-top-fade offset:400" style={styles.top} accessibilityRole="button"
          onPress={() => scroll.current?.scrollTo({ y: 0, animated: false })}>
          <Text>Back to top</Text>
        </Kui.Pressable>
      </View>
      <View style={styles.controls}>
        <Pressable ref={opener} accessibilityRole="button" accessibilityState={{ expanded: drawer }} onPress={() => setDrawer(!drawer)}>
          <Text>{drawer ? 'Close drawer' : 'Open drawer'}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: menu }} onPress={() => setMenu(!menu)}>
          <Text>{menu ? 'Close menu' : 'Open menu'}</Text>
        </Pressable>
      </View>
      <Kui fx={`${openingPresets.includes(selected ?? "") ? selected : "drawer-slide"} 320ms`} present={drawer} style={styles.panel}
        inputs={{ onOpened: () => { if (drawerTitle.current) AccessibilityInfo.sendAccessibilityEvent(drawerTitle.current, 'focus') } }}
        onExited={() => { if (opener.current) AccessibilityInfo.sendAccessibilityEvent(opener.current, 'focus') }}>
        <View ref={drawerTitle} accessible accessibilityRole="header"><Text>Drawer contents</Text></View>
        <Pressable accessibilityRole="button" onPress={() => setDrawer(false)}><Text>Close</Text></Pressable>
      </Kui>
      <Kui fx={`${selected === "menu-fullscreen" || selected === "mega-menu-drop" ? selected : "dropdown-open"} 280ms cascade:65ms`} present={menu} style={styles.panel}>
        {['Account', 'Preferences', 'Help'].map((item) => (
          <Kui.Pressable key={item} fx="menu-stagger-open 240ms" accessibilityRole="button" onPress={() => setMenu(false)}>
            <Text>{item}</Text>
          </Kui.Pressable>
        ))}
      </Kui>
      {['Overview', 'Topics', 'Resources', 'Contact'].map((section) => (
        <View key={section} style={styles.section}><Text accessibilityRole="header">{section}</Text></View>
      ))}
    </Kui.ScrollView>
  )
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  header: { padding: 16, backgroundColor: '#dbeafe' },
  top: { position: 'absolute', top: 8, right: 8, padding: 8, backgroundColor: '#c7d2fe' },
  controls: { flexDirection: 'row', gap: 20, padding: 16 },
  panel: { marginHorizontal: 16, padding: 16, gap: 12, backgroundColor: '#e0e7ff' },
  section: { minHeight: 220, margin: 16, padding: 16, backgroundColor: '#f1f5f9' },
})
